import AVFoundation
import ExpoModulesCore
import UIKit
import VisionKit

public final class ChargingScannerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GreenChargeScanner")

    AsyncFunction("scan") { (promise: Promise) in
      Task { @MainActor in
        guard #available(iOS 16.0, *),
              DataScannerViewController.isSupported,
              await AVCaptureDevice.requestAccess(for: .video),
              DataScannerViewController.isAvailable,
              let presenter = self.appContext?.utilities?.currentViewController(),
              presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil else {
          promise.reject("scanner_unavailable", "QR scanner unavailable")
          return
        }
        let scanner = DataScannerViewController(
          recognizedDataTypes: [.barcode(symbologies: [.qr])],
          recognizesMultipleItems: false,
          isHighlightingEnabled: true
        )
        let navigation = ScannerNavigation(rootViewController: scanner)
        navigation.modalPresentationStyle = .fullScreen
        navigation.result = promise
        scanner.delegate = navigation
        scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(
          barButtonSystemItem: .cancel, target: navigation, action: #selector(ScannerNavigation.cancel)
        )
        presenter.present(navigation, animated: true) {
          do { try scanner.startScanning() }
          catch { navigation.finish(nil, error: error) }
        }
      }
    }
  }
}

@available(iOS 16.0, *)
private final class ScannerNavigation: UINavigationController, DataScannerViewControllerDelegate {
  var result: Promise?

  @objc func cancel() { finish(nil) }

  func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
    for case .barcode(let code) in addedItems {
      if let value = code.payloadStringValue {
        finish(value)
        return
      }
    }
  }

  func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
    finish(nil, error: error)
  }

  func finish(_ code: String?, error: Error? = nil) {
    guard let pending = result else { return }
    result = nil
    (topViewController as? DataScannerViewController)?.stopScanning()
    dismiss(animated: true) {
      if let error { pending.reject(error) }
      else { pending.resolve(code) }
    }
  }
}
