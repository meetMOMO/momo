import MomoCore
import SwiftUI

/// The system offers its keyboard, dictation and the iPhone nearby for typing.
struct Login: View {
  @Environment(Session.self) private var session
  @State private var user = ""
  @State private var password = ""
  @State private var work = Work()

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text(verbatim: "Momo").font(.title3.bold())
        Text(words.notice(staff: session.staff)).font(.footnote).foregroundStyle(.secondary)
        if session.expired { Problem(text: words.expired) }
        Text(words.loginFromPhone).font(.footnote)
        TextField(words.account, text: $user)
          .textContentType(.username)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
        SecureField(words.password, text: $password)
          .textContentType(.password)
        Problem(text: work.problem)
        Button(words.login) {
          work.run { try await session.signIn(user: user, password: password) }
        }
        .buttonStyle(.borderedProminent)
        .disabled(work.busy || password.isEmpty || user.allSatisfy(\.isWhitespace))
        Text(words.loginIntro).font(.footnote).foregroundStyle(.secondary)
      }
    }
  }
}
