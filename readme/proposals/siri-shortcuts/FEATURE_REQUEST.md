# iOS: Create and append to notes using Siri and Shortcuts

## Problem

I would like to capture a thought in Joplin on my iPhone using Siri without navigating through the app. For example, while walking, I want to ask Siri to create a note, dictate its contents, and receive confirmation that Joplin saved it. App or device authentication may still be necessary.

Related requests already exist in the forum:

- [Siri support? Can I create/append to a note with Siri?](https://discourse.joplinapp.org/t/siri-support-can-i-create-append-to-a-note-with-siri/26637)
- [Feature Request: Siri Search](https://discourse.joplinapp.org/t/feature-request-siri-search/51638), which concerns a separate search use case.

## Requested behavior

Expose native iOS Shortcuts actions that can also be invoked through Siri:

1. **Create note**: accept dictated text, an optional title, and a configured destination notebook. If no destination is configured, ask for one or use an explicitly configured capture notebook.
2. **Append text to note**: accept dictated text and a previously selected target note. Resolve the note by its stable ID; ask the user to disambiguate if selecting it by title.
3. Give a clear completion response only after the change is durably saved. Report failures without claiming success.

Example interactions (desired behavior, not a promise of exact Siri phrase matching):

- English: "Siri, create a note in Joplin", followed by a content prompt.
- German: "Siri, erstelle eine Notiz in Joplin", followed by a content prompt.
- A user-created shortcut named "Capture thought" combines dictation with Joplin's Create note action and a fixed destination notebook.

## Suggested approach

Use Apple's App Intents framework with an App Shortcuts provider. Pass structured requests into the running React Native app and save through Joplin's existing model layer. Start with foreground execution so database initialization, the active profile, and Joplin's biometric lock remain under the app's control.

Device authentication and Joplin's app lock must both be respected. Locked, read-only, encrypted-but-unavailable, deleted, or cross-profile targets must not be modified. Do not put dictated text in deep-link URLs or diagnostic logs. Siri and dictation processing remain subject to the user's Apple settings.

For a first milestone, Create note alone would already be valuable. Append can follow once note selection and editor concurrency are handled correctly. This request does not require full Siri search or Apple Intelligence indexing.

## Acceptance criteria

- Create note works with a cold or warm app, online or offline, after any required authentication.
- Empty input, cancellation, missing notebooks, and expired or invalid targets produce clear outcomes without unwanted notes.
- Retrying the same captured request does not create duplicate notes or append text twice.
- Append preserves the current note body, including unsaved editor changes, or fails safely if it cannot do so.
- Siri confirms local persistence; network synchronization proceeds independently through Joplin's existing sync behavior.
- English and German dictation, Unicode, punctuation, and multiline text are covered by device testing.

## Implementation proposal

A design-only proposal is attached through the linked commit. It identifies the current integration points, the native/JavaScript request contract, persistence requirements, and a validation plan. It is not a tested implementation or a pull request.

Repository searches for `Siri` and `"App Intents"` on 2026-12-17 did not identify an existing feature issue for this functionality. The issue template directs general feature discussion to the forum; the earlier forum request is linked above for context and this issue is intended as a concrete implementation proposal.
