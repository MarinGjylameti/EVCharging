Pod::Spec.new do |s|
  s.name = 'GreenChargeScanner'
  s.version = '1.0.0'
  s.summary = 'Native QR scanning for GreenCharge connectors'
  s.homepage = 'https://ocppgreencharge.al'
  s.author = 'GreenCharge'
  s.license = { :type => 'Proprietary' }
  s.platforms = { :ios => '15.1' }
  s.source = { :path => '.' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.frameworks = 'VisionKit', 'AVFoundation'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
