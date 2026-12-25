import MomoCore
import SwiftUI

/// Opens in the newest conversation, because a glance at a watch is short. Going back leads to the others.
struct Home: View {
  @Environment(Session.self) private var session
  @Environment(\.scenePhase) private var phase
  @State private var path: [String] = []
  @State private var opened = false
  @State private var work = Work()

  var body: some View {
    NavigationStack(path: $path) {
      List {
        if let account = session.account {
          if account.onboarding == "pending" {
            Welcome(work: work)
          } else if account.agreed == false {
            // Nothing new is sent before this. What is already there can still be read.
            Text(words.agree).font(.footnote)
            Button(words.recheck) { work.run { try await session.reload() } }.disabled(work.busy)
          } else {
            Button {
              work.run { path = [try await session.start()] }
            } label: {
              Label(words.newConversation, systemImage: "plus")
            }
            .disabled(work.busy)
          }
          Problem(text: work.problem)
          ForEach(account.conversations) { place in
            NavigationLink(value: place.id) {
              VStack(alignment: .leading) {
                if let created = place.created {
                  Text(created, format: .dateTime.month().day().hour().minute())
                }
                if let origin = words.origin(place) {
                  Text(origin).font(.footnote).foregroundStyle(.secondary)
                }
              }
            }
          }
        } else if let problem = work.problem {
          Problem(text: problem)
          Button(words.retry) { load() }
        } else {
          ProgressView()
        }
        NavigationLink(words.settings) { Settings() }
        Text(words.notice(staff: session.staff)).font(.footnote).foregroundStyle(.secondary)
      }
      .navigationTitle(words.conversations)
      .navigationDestination(for: String.self) { Chat(conversation: session.conversation($0)) }
    }
    .onAppear { load() }
    .onChange(of: phase) { if phase == .active { load() } }
  }
  private func load() {
    work.run {
      try await session.reload()
      guard !opened, let account = session.account, account.onboarding != "pending" else { return }
      opened = true
      if path.isEmpty, let newest = account.conversations.first { path = [newest.id] }
    }
  }
}

/// Before the first message (MOMO-US-112, 613): who receives what is written. Nothing is remembered until the user
/// chooses it, which takes more reading than a watch has room for.
private struct Welcome: View {
  @Environment(Session.self) private var session
  let work: Work
  var body: some View {
    let receivers = session.channels.map { words.receivers($0.available) } ?? []
    VStack(alignment: .leading, spacing: 6) {
      Text(words.elsewhere)
      if !receivers.isEmpty {
        Text(words.receivers.title).font(.headline)
        ForEach(receivers, id: \.self) { Text($0) }
        Text(words.receivers.more).foregroundStyle(.secondary)
      }
    }
    .font(.footnote)
    Button(words.recheck) { work.run { try await session.reload() } }.disabled(work.busy)
    Button(words.skip) { work.run { try await session.skipOnboarding() } }.disabled(work.busy)
  }
}

private struct Settings: View {
  @Environment(Session.self) private var session
  @State private var work = Work()
  var body: some View {
    List {
      if let user = session.account?.user { Text(user.replacing(/^local:/, with: "")) }
      Button(words.logout, role: .destructive) { work.run { await session.signOut() } }.disabled(work.busy)
      Text(words.version.filled("version", Bundle.main.infoDictionary!["CFBundleShortVersionString"] as! String))
        .font(.footnote).foregroundStyle(.secondary)
    }
    .navigationTitle(words.settings)
  }
}
