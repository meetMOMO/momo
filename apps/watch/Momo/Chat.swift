import AVFoundation
import MomoCore
import SwiftUI
import WatchKit

struct Chat: View {
  @Environment(Session.self) private var session
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss
  @Bindable var conversation: Conversation
  @State private var speaker = Speaker()

  var body: some View {
    if conversation.removed {
      VStack(spacing: 8) {
        Text(words.removed)
        Button(words.conversations) { dismiss() }
      }
    } else {
      ScrollViewReader { list in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 8) {
            Text(words.notice(staff: session.staff)).font(.caption2).foregroundStyle(.secondary)
            if conversation.dataVersion == nil {
              if let problem { Problem(text: problem) } else { ProgressView().frame(maxWidth: .infinity) }
            } else if conversation.replies.isEmpty, conversation.pending.isEmpty {
              Text(words.empty)
            }
            ForEach(conversation.replies) { reply in
              Exchange(reply: reply, unsaved: reply.id == firstUnsaved, speaker: speaker)
            }
            ForEach(conversation.pending) { Unanswered(turn: $0, conversation: conversation) }
            composer.id("end")
          }
        }
        .onChange(of: conversation.replies.count) { before, count in
          withAnimation { list.scrollTo("end", anchor: .bottom) }
          // One that comes while the page is open is felt and read out. The ones from before are not.
          guard before > 0 || awaited, count > before, let newest = conversation.replies.last else { return }
          WKInterfaceDevice.current().play(.notification)
          AccessibilityNotification.Announcement(newest.reply).post()
        }
        .onChange(of: conversation.pending.count) { _, count in
          if count > 0 { awaited = true }
          withAnimation { list.scrollTo("end", anchor: .bottom) }
        }
      }
      .navigationTitle(session.account?.agent?.name ?? "Momo")
      .task(id: phase) { if phase == .active { await conversation.follow() } }
      .onChange(of: phase) { if phase != .active { speaker.stop() } }
      .onDisappear { speaker.stop() }
    }
  }
  @State private var awaited = false
  private var firstUnsaved: String? { conversation.replies.first { $0.unsaved == true }?.id }
  private var problem: String? {
    conversation.problem.map { words.failed($0) } ?? (conversation.online ? nil : words.reconnecting)
  }

  @ViewBuilder private var composer: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let stopped = session.account?.stopped.map(words.stopped) {
        Text(stopped.text).font(.footnote)
        if stopped.appeal { Text(words.appeal).font(.footnote).foregroundStyle(.secondary) }
      }
      if conversation.dataVersion != nil {
        Problem(text: problem)
        if conversation.unsure, !conversation.sending { Text(words.unsent).font(.footnote) }
      }
      TextField(words.say, text: $conversation.text)
        .onSubmit { send() }
        .disabled(conversation.sending || conversation.dataVersion == nil)
      // Said and sent in one go. The button is for what did not go out.
      if conversation.sending {
        ProgressView(words.sending)
      } else if conversation.ready {
        Button(words.retry) { send() }
      }
    }
  }
  private func send() {
    session.active()
    Task {
      await conversation.send()
      // This message may have stopped the replies, or they are written again.
      try? await session.reload()
    }
  }
}

private struct Exchange: View {
  @Environment(Session.self) private var session
  let reply: Reply
  let unsaved: Bool
  let speaker: Speaker
  var body: some View {
    Mine(text: reply.input)
    Text(reply.normal ? AttributedString(reply.reply) : withPhones(reply.reply))
      .padding(8)
      .background(.quaternary, in: .rect(cornerRadius: 12))
      .overlay { if !reply.normal { RoundedRectangle(cornerRadius: 12).stroke(.orange) } }
    if unsaved { Text(words.unsaved).font(.footnote).foregroundStyle(.secondary) }
    if reply.normal, session.channels?.speech == true, session.channels?.available.speech == true {
      let reading = speaker.reading == reply.id
      Button(reading ? words.quiet : words.speak, systemImage: reading ? "stop.fill" : "speaker.wave.2") {
        session.active()
        if reading { speaker.stop() } else { speaker.read(reply, from: session) }
      }
      .buttonStyle(.plain).font(.footnote).foregroundStyle(.tint)
      if speaker.failed?.id == reply.id { Problem(text: speaker.failed?.text) }
    }
  }
}
private struct Mine: View {
  let text: String
  var body: some View {
    Text(text)
      .padding(8)
      .background(.blue, in: .rect(cornerRadius: 12))
      .frame(maxWidth: .infinity, alignment: .trailing)
  }
}
private struct Unanswered: View {
  let turn: Pending
  let conversation: Conversation
  var body: some View {
    Mine(text: turn.input)
    if turn.working {
      ProgressView(words.processing).font(.footnote)
    } else {
      Text(words.paused).font(.footnote)
      Button(words.resume) { Task { await conversation.resume(turn) } }
    }
    Button(words.stop) { Task { await conversation.cancel(turn) } }
  }
}

/// Reads one reply at a time.
@MainActor @Observable
final class Speaker: NSObject, AVAudioPlayerDelegate {
  private(set) var reading: String?
  private(set) var failed: (id: String, text: String)?
  private var player: AVAudioPlayer?
  private var work: Task<Void, Never>?

  func read(_ reply: Reply, from session: Session) {
    stop()
    reading = reply.id
    work = Task {
      do {
        let sound = try await session.sound(of: reply)
        try Task.checkCancellation()
        try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        try AVAudioSession.sharedInstance().setActive(true)
        let player = try AVAudioPlayer(data: sound)
        player.delegate = self
        self.player = player
        player.play()
      } catch {
        // Stopped, perhaps because another one is being read already.
        if Task.isCancelled { return }
        reading = nil
        if let failure = Failure.told(error) { failed = (reply.id, words.failed(failure)) }
      }
    }
  }
  func stop() {
    work?.cancel()
    player?.stop()
    (work, player, reading, failed) = (nil, nil, nil, nil)
  }
  nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    let ended = ObjectIdentifier(player)
    Task { @MainActor in if self.player.map(ObjectIdentifier.init) == ended { stop() } }
  }
}
