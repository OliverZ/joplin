# Siri and Shortcuts implementation

This branch contains native iOS Create note and Append text App Intents, the React Native bridge and lifecycle integration, a model-backed save path, English/German native strings, and regression tests. It requires a macOS/Xcode build and physical iPhone validation before it can be considered ready to merge.

## Use

After installing a build containing this change, open iOS Shortcuts and add Joplin's Create note or Append text action. Configure the exact notebook name, or its ID if that name is duplicated. Append also accepts the exact note title or its ID. Actions use the currently active Joplin profile. They never search other profiles or choose arbitrarily between duplicate names.

Use the Text parameter with Shortcuts' Dictate Text action, or let Siri prompt for it. A shortcut with a fixed notebook and a personal name such as "Gedanken notieren" avoids repeating the destination on each invocation. App Shortcuts also expose the phrases "Create a note in Joplin" and "Erstelle eine Notiz in Joplin".

Joplin opens in the foreground and still requires its app lock to be satisfied. Append supports Markdown notes and requires the target note's editor to be closed. The action waits while a sync is running, and times out after 25 seconds if initialization, authentication, synchronization, or persistence has not completed. That timeout does not imply a write already in progress was rolled back: check Joplin before repeating the command.

## Implementation

- `ios/JoplinSiriIntents.swift` registers the actions and App Shortcuts, with the older foreground API and the iOS 26 execution mode.
- `ios/SiriCapture/Sources/SiriCaptureCore/SiriCaptureStore.swift` correlates native requests with completion, cancellation, and timeout. Payloads stay in memory; no note text is transported in URLs, clipboard, or preferences.
- `ios/JoplinSiriCapture.{swift,m}` exports the native queue to React Native through the existing native-module interoperability layer.
- `services/siriCapture/` drains pending requests only after startup and app authentication, pins a request to its initially observed profile, and rechecks authorization before committing. A 300 ms poll also handles cold-start delivery without a listener race.
- `packages/lib/models/ExternalNoteCapture.ts` resolves the targets, rejects unavailable content, saves a permanent note through `Note.save`, and atomically records a local receipt. `SaveOptions.previousQueries` lets a guarded receipt insertion and the note write participate in one transaction. If a target has changed since loading, the guard fails and the write is rolled back.
- Receipts use the existing profile-local `key_values` table, store only the request and note IDs, and expire after seven days. They are transport replay protection, not deduplication of separately dictated commands.

Read-only checks remain enabled in the model save. Locked notes, encrypted content awaiting decryption, trash, conflicts, and non-Markdown append targets are rejected. Opening a target editor blocks append even when that editor appears clean; this avoids guessing whether a delayed editor save is still pending. Newly dictated content may contain Markdown, just as ordinary typed note content can.

## Validation commands

Validated on Windows on 2026-12-17: the core library compiles, the mobile app passes TypeScript checking, all 16 database capture tests and all six isolated runner tests pass. ESLint and static Xcode project/resource checks also pass. The Swift tests, Xcode build/archive, App Intents metadata extraction, and physical-device tests have not been run on this machine.

From a normal, fully installed and built Joplin checkout:

```sh
yarn updateIgnored
yarn workspace @joplin/lib tsc --noEmit
yarn workspace @joplin/app-mobile tsc --noEmit
yarn workspace @joplin/lib test models/ExternalNoteCapture.test.js --runInBand
yarn workspace @joplin/app-mobile test --config jest.siri.config.js --runInBand
cd packages/app-mobile/ios/SiriCapture
swift test
```

On macOS, additionally install pods according to `readme/dev/BUILD.md`, open `ios/Joplin.xcworkspace`, and build/archive the Joplin application target. Check App Intents metadata extraction and the native-module interoperability layer on the current React Native version. No Siri entitlement or background execution mode has been added.

On a physical iPhone, verify Shortcuts discovery and English/German Siri invocation, cold/warm start, device authentication and Joplin's biometric lock, offline creation, ambiguous names, deleted and read-only targets, editor-open append rejection, profile switching, cancellation, timeout, and immediate termination around a save. Simulator tests and JavaScript tests do not establish that Siri execution and foreground transitions work on a device.

## Remaining product limitations

This first implementation takes explicit names/IDs rather than offering an AppEntity picker or automatically indexing the note collection. It does not provide Siri search, note readback, background capture, or recovery of an unsaved in-memory capture after process termination. The active profile must contain the selected notebook. Cross-device concurrent editing continues to use Joplin's existing sync/conflict behavior.

The original design document describes a broader possible implementation and is retained as historical design context; this document describes what is actually included in the branch.
