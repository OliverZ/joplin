import Foundation

enum SiriCaptureError: LocalizedError {
  case failed(String)

  var errorDescription: String? {
    guard case .failed(let status) = self else { return nil }
    let message: String
    switch status {
    case "invalid-input": message = "Provide a notebook and some text."
    case "ambiguous-target": message = "Several items have that name. Use the item's ID in your shortcut."
    case "unavailable-target": message = "The selected notebook or note is unavailable or cannot be edited."
    case "editor-busy": message = "Close the target note in Joplin before appending text."
    case "profile-changed": message = "The active Joplin profile changed. Please try again."
    case "cancelled": message = "The capture was cancelled before saving."
    case "timeout": message = "Joplin did not finish in time. Check Joplin before trying again."
    default: message = "Joplin could not confirm the save. Check Joplin before trying again."
    }
    return NSLocalizedString(message, comment: "Siri capture error")
  }
}

actor SiriCaptureStore {
  static let shared = SiriCaptureStore()

  private struct Pending {
    let request: [String: String]
    let continuation: CheckedContinuation<Void, Error>
    let sequence: Int
    var committing = false
    var timeout: Task<Void, Never>?
  }

  private var pending: [String: Pending] = [:]
  private var sequence = 0
  private let timeoutNanoseconds: UInt64

  init(timeoutNanoseconds: UInt64 = 25_000_000_000) {
    self.timeoutNanoseconds = timeoutNanoseconds
  }

  func capture(operation: String, notebook: String, note: String = "", title: String = "", body: String) async throws {
    guard !notebook.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          body.utf16.count <= 100000,
          notebook.utf16.count <= 4096, note.utf16.count <= 4096, title.utf16.count <= 4096,
          pending.count < 4 else { throw SiriCaptureError.failed("invalid-input") }

    let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    try await withTaskCancellationHandler(operation: {
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        guard !Task.isCancelled else {
          continuation.resume(throwing: CancellationError())
          return
        }
        sequence += 1
        pending[id] = Pending(request: [
          "requestId": id, "operation": operation,
          "folderSelector": notebook, "note": note, "title": title, "body": body,
        ], continuation: continuation, sequence: sequence)
        pending[id]?.timeout = Task {
          do {
            try await Task.sleep(nanoseconds: self.timeoutNanoseconds)
          } catch { return }
          self.complete(id, status: "timeout")
        }
      }
    }, onCancel: {
      Task { await self.complete(id, status: "cancelled") }
    })
  }

  func pendingRequests() -> [[String: String]] {
    pending.values.filter { !$0.committing }.sorted { $0.sequence < $1.sequence }.map { $0.request }
  }

  func beginCommit(_ id: String) -> Bool {
    guard var request = pending[id], !request.committing else { return false }
    request.committing = true
    pending[id] = request
    return true
  }

  func complete(_ id: String, status: String) {
    guard let request = pending.removeValue(forKey: id) else { return }
    request.timeout?.cancel()
    if status == "saved" {
      request.continuation.resume()
    } else {
      // Cancellation cannot roll back a write that JavaScript has already started committing.
      let actualStatus = request.committing && status == "cancelled" ? "storage-error" : status
      request.continuation.resume(throwing: SiriCaptureError.failed(actualStatus))
    }
  }
}
