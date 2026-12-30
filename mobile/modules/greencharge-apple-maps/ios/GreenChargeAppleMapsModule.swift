import ExpoModulesCore
import MapKit
import UIKit

public final class GreenChargeAppleMapsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GreenChargeAppleMaps")

    View(AppleStationMapView.self) {
      Events("onCameraChanged", "onStationSelected", "onMapLoadFailed", "onMapLoaded")
      Prop("camera") { (view: AppleStationMapView, value: MapCamera?) in
        view.setCamera(value)
      }
      Prop("pins") { (view: AppleStationMapView, value: [StationPin]) in
        view.setPins(value)
      }
      Prop("initialLocation") { (view: AppleStationMapView, value: MapLocation?) in
        view.setLocation(value)
      }
      Prop("locationLabel") { (view: AppleStationMapView, value: String) in
        view.setLocationLabel(value)
      }
      Prop("dark") { (view: AppleStationMapView, value: Bool) in
        view.overrideUserInterfaceStyle = value ? .dark : .light
      }
    }
  }
}

private struct MapLocation: Record {
  @Field var latitude = 0.0
  @Field var longitude = 0.0

  var coordinate: CLLocationCoordinate2D {
    CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
  }
}

private struct MapCamera: Record {
  @Field var latitude = 0.0
  @Field var longitude = 0.0
  @Field var zoom = 10.0

  var coordinate: CLLocationCoordinate2D {
    CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
  }
}

private struct StationPin: Record {
  @Field var id = ""
  @Field var latitude = 0.0
  @Field var longitude = 0.0
  @Field var name = ""
  @Field var label = ""
  @Field var color = UIColor.systemGreen
  @Field var glyph = "ϟ"
  @Field var selected = false
}

private final class StationAnnotation: MKPointAnnotation {
  var pin: StationPin

  init(_ pin: StationPin) {
    self.pin = pin
    super.init()
    update(pin)
  }

  func update(_ pin: StationPin) {
    self.pin = pin
    title = pin.name
    coordinate = CLLocationCoordinate2D(latitude: pin.latitude, longitude: pin.longitude)
  }
}

private final class AppleStationMapView: ExpoView, MKMapViewDelegate {
  let onCameraChanged = EventDispatcher()
  let onStationSelected = EventDispatcher()
  let onMapLoadFailed = EventDispatcher()
  let onMapLoaded = EventDispatcher()

  private let map = MKMapView()
  private let openingLocation = MKPointAnnotation()
  private var pins: [String: StationAnnotation] = [:]
  private var showingOpeningLocation = false
  private var pendingCamera: MapCamera?
  private var settingCamera = false
  private var requestedRegion: MKMapRect?
  private var lastCameraEvent = 0.0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    map.delegate = self
    map.isPitchEnabled = false
    map.isRotateEnabled = false
    map.showsCompass = false
    map.pointOfInterestFilter = .excludingAll
    addSubview(map)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    map.frame = bounds
    applyCamera()
  }

  func setCamera(_ camera: MapCamera?) {
    guard let camera, CLLocationCoordinate2DIsValid(camera.coordinate), camera.zoom.isFinite else { return }
    pendingCamera = camera
    applyCamera()
  }

  private func applyCamera() {
    guard let camera = pendingCamera, bounds.width > 0, bounds.height > 0 else { return }
    pendingCamera = nil
    let point = MKMapPoint(camera.coordinate)
    let zoom = min(22, max(-1, camera.zoom))
    let scale = MKMapRect.world.size.width / (256 * pow(2, zoom))
    let width = min(MKMapRect.world.size.width, Double(bounds.width) * scale)
    let height = min(MKMapRect.world.size.height, Double(bounds.height) * scale)
    let rect = MKMapRect(x: point.x - width / 2, y: point.y - height / 2, width: width, height: height)
    settingCamera = true
    map.setVisibleMapRect(rect, animated: false)
    requestedRegion = map.visibleMapRect
    settingCamera = false
  }

  func setPins(_ values: [StationPin]) {
    let ids = Set(values.map(\.id))
    for id in pins.keys.filter({ !ids.contains($0) }) {
      if let removed = pins.removeValue(forKey: id) { map.removeAnnotation(removed) }
    }
    for pin in values {
      if let annotation = pins[pin.id] {
        annotation.update(pin)
        if let view = map.view(for: annotation) as? MKMarkerAnnotationView {
          style(view, for: pin)
        }
      } else {
        let annotation = StationAnnotation(pin)
        pins[pin.id] = annotation
        map.addAnnotation(annotation)
      }
    }
  }

  func setLocation(_ location: MapLocation?) {
    guard let location, CLLocationCoordinate2DIsValid(location.coordinate) else {
      if showingOpeningLocation {
        map.removeAnnotation(openingLocation)
        showingOpeningLocation = false
      }
      return
    }
    openingLocation.coordinate = location.coordinate
    if !showingOpeningLocation {
      map.addAnnotation(openingLocation)
      showingOpeningLocation = true
    }
  }

  func setLocationLabel(_ label: String) {
    openingLocation.title = label
    map.view(for: openingLocation)?.accessibilityLabel = label
  }

  private func style(_ view: MKMarkerAnnotationView, for pin: StationPin) {
    view.markerTintColor = pin.color
    view.glyphText = pin.glyph
    view.titleVisibility = .hidden
    view.subtitleVisibility = .hidden
    view.displayPriority = pin.selected ? .required : .defaultHigh
    view.accessibilityLabel = pin.label
    view.accessibilityTraits = .button
  }

  func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
    if let station = annotation as? StationAnnotation {
      let view = mapView.dequeueReusableAnnotationView(withIdentifier: "station") as? MKMarkerAnnotationView
        ?? MKMarkerAnnotationView(annotation: station, reuseIdentifier: "station")
      view.annotation = station
      style(view, for: station.pin)
      return view
    }
    if let location = annotation as? MKPointAnnotation, location === openingLocation {
      let view = MKMarkerAnnotationView(annotation: location, reuseIdentifier: nil)
      view.markerTintColor = .systemBlue
      view.glyphImage = UIImage(systemName: "location.fill")
      view.titleVisibility = .hidden
      view.accessibilityLabel = location.title
      view.isEnabled = false
      return view
    }
    return nil
  }

  func mapView(_ mapView: MKMapView, didSelect view: MKAnnotationView) {
    guard let station = view.annotation as? StationAnnotation else { return }
    mapView.deselectAnnotation(station, animated: false)
    onStationSelected(["id": station.pin.id])
  }

  func mapViewDidChangeVisibleRegion(_ mapView: MKMapView) {
    if ProcessInfo.processInfo.systemUptime - lastCameraEvent >= 0.1 {
      publishCamera()
    }
  }

  func mapView(_ mapView: MKMapView, regionDidChangeAnimated animated: Bool) {
    publishCamera()
  }

  private func publishCamera() {
    let region = map.visibleMapRect
    guard let requestedRegion, !settingCamera, map.bounds.width > 0, region.size.width > 0 else { return }
    lastCameraEvent = ProcessInfo.processInfo.systemUptime
    let center = map.centerCoordinate
    let zoom = log2(MKMapRect.world.size.width / region.size.width * Double(map.bounds.width) / 256)
    let interactive = abs(region.midX - requestedRegion.midX) > 1
      || abs(region.midY - requestedRegion.midY) > 1
      || abs(region.size.width - requestedRegion.size.width) > 1
    onCameraChanged(["latitude": center.latitude, "longitude": center.longitude, "zoom": zoom, "interactive": interactive])
  }

  func mapViewDidFinishLoadingMap(_ mapView: MKMapView) {
    onMapLoaded()
  }

  func mapViewDidFailLoadingMap(_ mapView: MKMapView, withError error: Error) {
    onMapLoadFailed()
  }
}
