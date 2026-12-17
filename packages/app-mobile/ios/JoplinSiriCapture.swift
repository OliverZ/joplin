import Foundation

@objc(JoplinSiriCapture)
class JoplinSiriCapture: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(pendingRequests:reject:)
  func pendingRequests(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    Task { resolve(await SiriCaptureStore.shared.pendingRequests()) }
  }

  @objc(beginCommit:resolve:reject:)
  func beginCommit(_ id: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    Task { resolve(await SiriCaptureStore.shared.beginCommit(id)) }
  }

  @objc(complete:status:resolve:reject:)
  func complete(_ id: String, status: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    Task {
      await SiriCaptureStore.shared.complete(id, status: status)
      resolve(nil)
    }
  }
}
