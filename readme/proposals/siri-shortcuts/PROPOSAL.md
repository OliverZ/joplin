# Proposal: Siri capture through iOS App Intents

Status: original design. The `feature/ios-siri-shortcuts` branch now includes an implementation described in [IMPLEMENTATION.md](IMPLEMENTATION.md), with explicit limits and validation requirements. This document retains the broader original design for context.

## Outcome and scope

An iPhone user can invoke a Joplin shortcut through Siri, dictate text, and create a persistent note in a configured notebook. A second milestone supports appending text to a selected note. Confirmation means the local write completed; it does not mean synchronization completed.

Start with foreground execution. Fully background capture, locked-device capture without authentication, Siri search, note readback, attachments, and Apple Intelligence indexing require separate designs.

## Source baseline

Inspected upstream `dev` at commit [`e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be`](https://github.com/laurent22/joplin/commit/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be) on 2026-12-17:

- [`packages/app-mobile/ios/AppDelegate.swift`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/ios/AppDelegate.swift) constructs the Expo/React Native factory; its comments delegate window creation and startup to the scene lifecycle.
- [`packages/app-mobile/ios/SceneDelegate.swift`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/ios/SceneDelegate.swift) handles cold and warm quick actions. This is a lifecycle reference, not an existing Siri implementation.
- [`packages/app-mobile/root.tsx`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/root.tsx) initializes the app and defers share/callback processing until `biometricsDone`. Siri handling should use the same authentication and readiness conditions.
- [`packages/app-mobile/setupQuickActions.ts`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/setupQuickActions.ts) invokes the `newNote` command for home-screen quick actions. These shortcuts are different from Siri/App Shortcuts.
- [`packages/app-mobile/commands/newNote.ts`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/commands/newNote.ts) selects the active folder and calls `Note.save` with `{ provisional: true }`. It returns no persisted-note result. Calling it unchanged is insufficient for Siri's explicit destination and saved-success contract.
- [`packages/app-mobile/ios/Podfile`](https://github.com/laurent22/joplin/blob/e9e0a8c07dbb7141fc66fcb57fc0c9d5da7754be/packages/app-mobile/ios/Podfile) uses `ios.deploymentTarget` or a 16.4 fallback. Inspect the resolved project target before implementation; do not infer it from the historical Share Extension README.

## Native actions and compatibility

Add Swift intents to the main iOS application target, plus an `AppShortcutsProvider` with localized phrases that include the application name. Register sources with the Xcode project and verify App Intents metadata extraction in the archive build.

- `CreateNoteIntent`: required body, optional title, optional notebook entity. A missing notebook resolves to the user's explicit capture destination or asks for a choice.
- `AppendToNoteIntent`: required body and note entity. Defer this action until the second milestone.
- Entity identifiers include the profile ID and the notebook/note ID. Titles are display labels, never write keys. Limit discovery to the active, authenticated profile and expose only user-selected targets initially. Stale selections must fail safely.

App Intents and App Shortcuts are available from iOS 16. Use availability checks against the actual deployment target. For iOS 26 and later, specify foreground execution using `supportedModes` and `.foreground(.immediate)`. For older supported versions, use the compatible `openAppWhenRun` behavior. The exact Swift declarations must be compiled with the project's Xcode SDK; this document deliberately contains no unbuilt native scaffold.

Set an authentication policy requiring authentication, then separately enforce Joplin's biometric lock in JavaScript. Apple's policy can permit execution on a locked iPhone if an originating device such as an Apple Watch is unlocked; it must not replace Joplin's own app-lock check.

## Native/JavaScript boundary

Implement a small native module compatible with Joplin's current React Native/Expo setup. It owns request delivery and result correlation. The following is a proposed protocol, not an existing Joplin API:

```typescript
type CaptureRequest = {
  version: 1;
  requestId: string;
  profileId: string;
  operation: 'create' | 'append';
  body: string;
  title?: string;
  targetId: string; // Notebook for create; note for append.
};

type CaptureResult =
  | { requestId: string; status: 'saved'; noteId: string }
  | { requestId: string; status: 'cancelled' }
  | {
      requestId: string;
      status: 'failed';
      code: 'invalid-input' | 'unavailable-target' | 'locked'
        | 'profile-changed' | 'editor-busy' | 'storage-error';
    };
```

1. The intent resolves user input and creates a request ID once for that capture attempt. Retain the same ID across transport retries; a deliberately repeated command gets a new ID.
2. Keep the payload in process memory for the initial foreground design. An event wakes JavaScript, and an explicit pending-request getter handles cold startup or an event emitted before the listener attaches. Never use a raw text URL, clipboard, or plaintext preferences as transport.
3. After initialization and successful app authentication, JavaScript drains requests serially. Pin each request to the chosen profile. Abort on a profile switch; never silently redirect to the new profile.
4. A capture service validates the request and target, performs the write through Joplin's model layer, and records the request's completion atomically with the write. Native code must not write directly to Joplin's SQLite database.
5. Return the corresponding result to the waiting intent. Only a committed `saved` result permits Siri to announce success. Use a generic localized response rather than speaking private content.
6. Cancellation before commit discards the request. Cancellation or timeout after commit must leave the saved note intact and expose its actual status if the same request is retried. Never automatically replay an ambiguous request as a new request ID.

Do not assume iOS will grant unlimited time for app initialization or authentication. Measure the actual intent execution budget. If it expires, the intent must give a non-success response and cancel work that has not started committing. A crash can lose an in-memory request before commit; durable capture across termination is explicitly outside the first milestone. A later durable queue would require a separately reviewed protected storage design and expiry policy.

## Persistence and write correctness

Extract or add a shared create service with explicit notebook, title, and body arguments and a returned note ID. Inspect the complete provisional-note lifecycle before choosing how to finalize a note. The Siri path must create a non-provisional persisted note, validate folder writability and lock state through existing application policies, and retain the normal sorting and model events. Avoid duplicating the user interface command's implicit active-folder behavior.

For replay protection, introduce a profile-local request ledger with a unique request-ID constraint. Use a model-compatible transaction encompassing both the note mutation and the ledger result. Review Joplin's existing transaction and migration facilities before implementing this; do not assume nested `Note.save` calls share a transaction automatically. A repeated ID returns the recorded outcome without another mutation. Bound ledger retention and keep only the request ID, operation, note ID, and timestamp, not dictated text. Do not promise crash-safe replay until atomicity is implemented and tested.

Append needs additional work: serialize against other captures, re-fetch the current note, validate it is writable, available, and outside trash, and coordinate with any active editor. Flush or reconcile unsaved editor content through the existing editor lifecycle before a model update. If this cannot be done safely, return `editor-busy`. Do not overwrite an editor buffer with stale model content. Append with a documented separator, preserve existing content, and handle concurrent sync changes through Joplin's normal model/sync mechanisms. An exact cross-device merge guarantee is outside scope.

Siri input is plain text. Preserve Unicode and multiline content, reject whitespace-only input, and define a reasonable input-size bound. Treat dictated text purely as content. Use existing default title behavior when no title was supplied. Saving locally must not require connectivity or synchronously wait for a sync run.

## Proposed implementation locations

These are new paths to consider, not files included in this commit:

- `packages/app-mobile/ios/Joplin/AppIntents/`: Swift intents, entities, provider, and native delivery module.
- `packages/app-mobile/services/siriCapture/`: request validation, profile/auth readiness, serialized handling, and persistence orchestration.
- `packages/app-mobile/root.tsx`: attach and detach listeners; drain pending requests after initialization and authentication.
- Existing note service/model and migration layers: shared persistent creation, append coordination, and transactional request ledger.
- Xcode project and localization resources: target membership, intent metadata, and translated action names/prompts.

The final service layout and native module registration should follow repository conventions after a full checkout review. No Siri entitlement or background mode should be added speculatively; validate requirements against the selected App Intents integration and archive signing.

## Delivery and validation

Milestone 1 delivers authenticated foreground Create note and its replay-safe persistence. Milestone 2 adds explicit note selection and Append after editor coordination is verified. Background execution requires a later lifecycle and database-access design.

Required automated checks for an implementation: input validation; profile isolation; unavailable/locked/read-only/deleted targets; duplicate request IDs; failure and rollback between model write and ledger update; listener attachment races; cancellation before and after commit; and append with a dirty editor. Run the relevant model/service tests, TypeScript checks, and existing mobile checks required by the repository.

Required Xcode/device checks: archive and metadata extraction; discoverability in Shortcuts and Siri; cold and warm start; foreground and background app state; offline capture; device authentication and Joplin biometrics; cancellation and timeout; profile changes; English and German dictation; punctuation and multiline input; and app termination immediately before/after commit. Siri recognition and App Intents behavior require a physical iPhone; simulator or TypeScript checks alone are insufficient.

Validation performed for this proposal: read-only inspection of the pinned upstream source files and Apple's documentation, plus review of the request/result design. No app build or runtime behavior has been validated.

## References

- [Apple: AppIntent](https://developer.apple.com/documentation/appintents/appintent)
- [Apple: AppShortcutsProvider](https://developer.apple.com/documentation/appintents/appshortcutsprovider)
- [Apple: supportedModes](https://developer.apple.com/documentation/appintents/appintent/supportedmodes)
- [Apple: openAppWhenRun compatibility guidance](https://developer.apple.com/documentation/appintents/appintent/openappwhenrun)
- [Apple: requiresAuthentication](https://developer.apple.com/documentation/appintents/intentauthenticationpolicy/requiresauthentication)
- [Existing Siri capture forum request](https://discourse.joplinapp.org/t/siri-support-can-i-create-append-to-a-note-with-siri/26637)
- [Related Siri search request](https://discourse.joplinapp.org/t/feature-request-siri-search/51638)

Joplin's issue configuration links feature discussions to the forum and permits blank issues. This proposal is intended to accompany the requested GitHub feature issue. No upstream pull request is proposed: the project's [current contribution policy](https://github.com/laurent22/joplin/issues/16803) restricts pull requests to approved contributors.
