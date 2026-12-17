import XCTest
@testable import SiriCaptureCore

final class SiriCaptureStoreTests: XCTestCase {
  private func nextRequest(_ store: SiriCaptureStore) async throws -> [String: String] {
    for _ in 0..<1000 {
      if let request = await store.pendingRequests().first { return request }
      try await Task.sleep(nanoseconds: 1_000_000)
    }
    XCTFail("No pending capture request")
    throw SiriCaptureError.failed("timeout")
  }

  func testCompletionWaitsForSaveAndClaimsOnlyOnce() async throws {
    let store = SiriCaptureStore()
    let capture = Task { try await store.capture(operation: "create", notebook: "Inbox", body: "Thought") }
    let request = try await nextRequest(store)
    let id = try XCTUnwrap(request["requestId"])
    XCTAssertEqual(request["body"], "Thought")
    let accepted = await store.beginCommit(id)
    let duplicate = await store.beginCommit(id)
    XCTAssertTrue(accepted)
    XCTAssertFalse(duplicate)
    let pending = await store.pendingRequests()
    XCTAssertTrue(pending.isEmpty)
    await store.complete(id, status: "saved")
    try await capture.value
    await store.complete(id, status: "saved")
  }

  func testCancellationPreventsAWaitingRequestFromBeingClaimed() async throws {
    let store = SiriCaptureStore()
    let capture = Task { try await store.capture(operation: "create", notebook: "Inbox", body: "Thought") }
    let request = try await nextRequest(store)
    let id = try XCTUnwrap(request["requestId"])
    capture.cancel()
    do { try await capture.value; XCTFail("Expected cancellation") } catch {}
    let accepted = await store.beginCommit(id)
    XCTAssertFalse(accepted)
  }

  func testCancellationDuringCommitDoesNotClaimTheWriteWasRolledBack() async throws {
    let store = SiriCaptureStore()
    let capture = Task { try await store.capture(operation: "append", notebook: "Inbox", note: "Daily", body: "Thought") }
    let request = try await nextRequest(store)
    let id = try XCTUnwrap(request["requestId"])
    _ = await store.beginCommit(id)
    capture.cancel()
    do {
      try await capture.value
      XCTFail("Expected uncertain save status")
    } catch SiriCaptureError.failed(let status) {
      XCTAssertEqual(status, "storage-error")
    }
  }

  func testFailureNeverResolvesAsSuccess() async throws {
    let store = SiriCaptureStore()
    let capture = Task { try await store.capture(operation: "create", notebook: "Inbox", body: "Thought") }
    let request = try await nextRequest(store)
    let id = try XCTUnwrap(request["requestId"])
    await store.complete(id, status: "unavailable-target")
    do {
      try await capture.value
      XCTFail("Expected failure")
    } catch SiriCaptureError.failed(let status) {
      XCTAssertEqual(status, "unavailable-target")
    }
  }

  func testEmptyInputNeverEntersTheQueue() async throws {
    let store = SiriCaptureStore()
    do {
      try await store.capture(operation: "create", notebook: "Inbox", body: " \n ")
      XCTFail("Expected input validation error")
    } catch {}
    let pending = await store.pendingRequests()
    XCTAssertTrue(pending.isEmpty)
  }

  func testTimeoutRemovesAWaitingRequest() async throws {
    let store = SiriCaptureStore(timeoutNanoseconds: 1_000_000)
    do {
      try await store.capture(operation: "create", notebook: "Inbox", body: "Thought")
      XCTFail("Expected timeout")
    } catch SiriCaptureError.failed(let status) {
      XCTAssertEqual(status, "timeout")
    }
    let pending = await store.pendingRequests()
    XCTAssertTrue(pending.isEmpty)
  }
}
