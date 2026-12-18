import SwiftUI

@main struct RelayApp: App {
    var body: some Scene {
        Window("Kinlo", id: "main") {
            RootView().frame(minWidth: 780, minHeight: 540)
        }
        .defaultSize(width: 1100, height: 720)
        .windowStyle(.titleBar)
    }
}

enum SectionKind: String, CaseIterable, Identifiable {
    case today = "Today", companies = "Customers", contacts = "Contacts", timeline = "Timeline"
    case commitments = "Commitments", deals = "Pipeline", goals = "Goals", suggestions = "AI Review"

    var id: String { rawValue }
    var icon: String {
        switch self {
        case .today: "sun.max"
        case .companies: "building.2"
        case .contacts: "person.crop.rectangle"
        case .timeline: "clock"
        case .commitments: "checkmark.circle"
        case .deals: "chart.bar.xaxis"
        case .goals: "target"
        case .suggestions: "sparkles"
        }
    }
    var singular: String {
        switch self {
        case .companies: "Customer"
        case .contacts: "Contact"
        case .timeline: "Activity"
        case .commitments: "Commitment"
        case .deals: "Deal"
        case .goals: "Goal"
        default: rawValue
        }
    }
    var key: String? {
        switch self {
        case .companies: "companies"
        case .contacts: "contacts"
        case .timeline: "timeline"
        case .commitments: "commitments"
        case .deals: "deals"
        case .goals: "goals"
        default: nil
        }
    }
}

@MainActor @Observable final class RelayModel {
    let api = RelayAPI()
    var profile: Profile?
    var workspaceID: String?
    var data: WorkspaceData?
    var busy = false
    var message: String?
    var error: String?

    var canWrite: Bool { data.map { $0.role != "viewer" } ?? false }

    func signIn(email: String, password: String, name: String?) async {
        await run(clearOnUnauthorized: false) {
            let result = try await api.authenticate(email: email, password: password, name: name)
            if name != nil && result.token == nil {
                message = "Check your email to verify your account, then sign in."
                return
            }
            try await reloadProfile()
        }
    }

    func signOut() async {
        // Always clear local data/cookies, even if server revocation is offline.
        await run { defer { clearSession() }; try await api.signOut() }
    }

    func select(_ id: String) async {
        await run {
            data = nil
            workspaceID = id
            data = try await api.workspace(id)
        }
    }

    func refresh() async { await run { try await reloadProfile() } }

    func createWorkspace(_ name: String, demo: Bool) async -> Bool {
        var saved = false
        await run {
            let result = try await api.createWorkspace(name: name, demo: demo)
            saved = true
            workspaceID = result.id
            data = nil
            try await reloadProfile()
        }
        return saved
    }

    func mutate(_ action: String, _ fields: [String: Any]) async -> Bool {
        guard let workspaceID, canWrite else { return false }
        var saved = false
        await run {
            try await api.mutate(action, in: workspaceID, fields: fields)
            saved = true
            data = try await api.workspace(workspaceID)
        }
        return saved
    }

    private func reloadProfile() async throws {
        let profile = try await api.profile()
        self.profile = profile
        let next = profile.workspaces.first(where: { $0.id == workspaceID }) ?? profile.workspaces.first
        if next?.id != workspaceID { data = nil }
        workspaceID = next?.id
        if let workspaceID { data = try await api.workspace(workspaceID) }
    }

    private func clearSession() {
        api.clearLocalSession()
        data = nil
        workspaceID = nil
        profile = nil
    }

    private func run(clearOnUnauthorized: Bool = true, _ operation: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        error = nil
        message = nil
        defer { busy = false }
        do { try await operation() }
        catch let failure as RelayError {
            if failure.status == 401 && clearOnUnauthorized { clearSession() }
            if failure.status == 403 && clearOnUnauthorized { data = nil }
            error = failure.localizedDescription
        } catch let failure as URLError where [.cannotConnectToHost, .networkConnectionLost, .timedOut, .notConnectedToInternet].contains(failure.code) {
            error = "Could not reach the Kinlo service. Check your connection. If you signed out, local data was cleared, but server-side session revocation could not be confirmed."
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RootView: View {
    @State private var model = RelayModel()

    var body: some View {
        if let profile = model.profile {
            DesktopView(model: model, profile: profile)
        } else {
            SignInView(model: model)
        }
    }
}

struct SignInView: View {
    let model: RelayModel
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var registering = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Image(systemName: "person.2.circle.fill")
                .font(.system(size: 42)).foregroundStyle(Color.accentColor)
            Text("Kinlo").font(.largeTitle.bold())
            Text(registering ? "Create your CRM account" : "Sign in to your CRM workspace")
                .foregroundStyle(.secondary)
            if registering { TextField("Your name", text: $name) }
            TextField("Email", text: $email)
            SecureField("Password", text: $password)
            if registering { Text("Use a unique password of at least 12 characters.").font(.caption) }
            #if DEBUG
            Text("Development build. Email verification may be disabled; use fictional data.")
                .font(.caption).foregroundStyle(.secondary)
            #else
            Text("Your connection uses HTTPS. Email verification is required by the production service.")
                .font(.caption).foregroundStyle(.secondary)
            #endif
            if let error = model.error { Text(error).foregroundStyle(.red) }
            if let message = model.message { Text(message).foregroundStyle(.secondary) }
            HStack {
                Button(registering ? "Create Account" : "Sign In", action: submit)
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.isEmpty || (registering && (name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.count < 12)))
                Button(registering ? "Back to Sign In" : "Create an Account") {
                    registering.toggle(); password = ""; model.error = nil; model.message = nil
                }.buttonStyle(.borderless)
                if model.busy { ProgressView().controlSize(.small) }
            }
        }
        .textFieldStyle(.roundedBorder)
        .disabled(model.busy)
        .frame(width: 360)
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func submit() {
        Task {
            await model.signIn(email: email, password: password, name: registering ? name : nil)
            password = ""
        }
    }
}
