import AppIntents

@available(iOS 16.0, *)
struct CreateJoplinNoteIntent: AppIntent {
  static var title: LocalizedStringResource = "Create a Joplin note"
  static var description = IntentDescription("Save text to a named notebook in the active Joplin profile. Unlocking Joplin may be required.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  static var openAppWhenRun = true

  @available(iOS 26.0, *)
  static var supportedModes: IntentModes { .foreground(.immediate) }

  @Parameter(title: "Notebook", description: "Exact notebook name or notebook ID. Duplicate names require an ID.", requestValueDialog: "Which Joplin notebook?")
  var notebook: String

  @Parameter(title: "Text", requestValueDialog: "What would you like to write?")
  var body: String

  @Parameter(title: "Title")
  var noteTitle: String?

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await SiriCaptureStore.shared.capture(operation: "create", notebook: notebook, title: noteTitle ?? "", body: body)
    return .result(dialog: "Saved in Joplin.")
  }
}

@available(iOS 16.0, *)
struct AppendToJoplinNoteIntent: AppIntent {
  static var title: LocalizedStringResource = "Append to a Joplin note"
  static var description = IntentDescription("Append text to a Markdown note in the active Joplin profile. Close the target note in Joplin first.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  static var openAppWhenRun = true

  @available(iOS 26.0, *)
  static var supportedModes: IntentModes { .foreground(.immediate) }

  @Parameter(title: "Notebook", description: "Exact notebook name or notebook ID.", requestValueDialog: "Which Joplin notebook?")
  var notebook: String

  @Parameter(title: "Note", description: "Exact note title or note ID. Duplicate titles require an ID.", requestValueDialog: "Which Joplin note?")
  var note: String

  @Parameter(title: "Text", requestValueDialog: "What would you like to add?")
  var body: String

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await SiriCaptureStore.shared.capture(operation: "append", notebook: notebook, note: note, body: body)
    return .result(dialog: "Saved in Joplin.")
  }
}

@available(iOS 16.0, *)
struct JoplinAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: CreateJoplinNoteIntent(), phrases: [
      "Create a note in \(.applicationName)",
    ], shortTitle: "Create note", systemImageName: "square.and.pencil")
    AppShortcut(intent: AppendToJoplinNoteIntent(), phrases: [
      "Append to a note in \(.applicationName)",
    ], shortTitle: "Append text", systemImageName: "text.append")
  }
}
