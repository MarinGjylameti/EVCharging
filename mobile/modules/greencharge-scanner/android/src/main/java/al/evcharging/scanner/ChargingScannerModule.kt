package al.evcharging.scanner

import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ChargingScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GreenChargeScanner")

    AsyncFunction("scan") { promise: Promise ->
      val options = GmsBarcodeScannerOptions.Builder()
        .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
        .build()
      GmsBarcodeScanning.getClient(appContext.throwingActivity, options)
        .startScan()
        .addOnSuccessListener { promise.resolve(it.rawValue.orEmpty()) }
        .addOnCanceledListener { promise.resolve(null) }
        .addOnFailureListener { promise.reject("scanner_unavailable", "QR scanner unavailable", it) }
    }
  }
}
