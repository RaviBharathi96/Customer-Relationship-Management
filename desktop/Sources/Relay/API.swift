import Foundation

struct Workspace: Decodable, Identifiable {
    let id: String
    let name: String
    let role: String
}

struct Profile: Decodable {
    let name: String
    let workspaces: [Workspace]
}

struct Record: Decodable, Identifiable {
    let id: String
    let name, companyId, industry, website, email, title, status, type, author: String?
    let content, description, due, stage, value, sourceId, date: String?
    let analyzed: Bool?

    var headline: String { name ?? title ?? description ?? type ?? "Record" }
}

struct WorkspaceData: Decodable {
    let role: String
    let aiEnabled: Bool
    let companies, contacts, timeline, commitments, deals, goals, suggestions: [Record]

    subscript(section: SectionKind) -> [Record] {
        switch section {
        case .today: commitments.filter { $0.status == "open" }
        case .companies: companies
        case .contacts: contacts
        case .timeline: Array(timeline.reversed())
        case .commitments: commitments
        case .deals: deals
        case .goals: goals
        case .suggestions: suggestions.filter { $0.status == "pending" }
        }
    }
}

struct Created: Decodable { let id: String }
struct AuthReply: Decodable { let token: String? }
struct Accepted: Decodable {} // Auth and CRM write endpoints return different success fields.
private struct Message: Decodable { let message: String }

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor final class RelayAPI {
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.tlsMinimumSupportedProtocolVersion = .TLSv12
        config.httpMaximumConnectionsPerHost = 4
        config.timeoutIntervalForResource = 30
        config.timeoutIntervalForRequest = 20
        return URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }()

    func profile() async throws -> Profile { try await request("/api/desktop") }

    func workspace(_ id: String) async throws -> WorkspaceData {
        try await request("/api/desktop", query: [.init(name: "workspace", value: id)])
    }

    func authenticate(email: String, password: String, name: String?) async throws -> AuthReply {
        var body: [String: Any] = ["email": email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), "password": password]
        if let name { body["name"] = name }
        else { body["rememberMe"] = false }
        return try await request(name == nil ? "/api/auth/sign-in/email" : "/api/auth/sign-up/email", body: body)
    }

    func clearLocalSession() {
        if let storage = session.configuration.httpCookieStorage {
            for cookie in storage.cookies ?? [] { storage.deleteCookie(cookie) }
        }
    }

    func signOut() async throws {
        defer { clearLocalSession() }
        let _: Accepted = try await request("/api/auth/sign-out", body: [:])
    }

    func createWorkspace(name: String, demo: Bool) async throws -> Created {
        try await request("/api/desktop", body: ["action": "createWorkspace", "name": name, "loadDemo": demo])
    }

    func mutate(_ action: String, in workspace: String, fields: [String: Any]) async throws {
        var body = fields
        body["workspaceId"] = workspace
        body["action"] = action
        let _: Accepted = try await request("/api/desktop", body: body)
    }

    private func request<T: Decodable>(_ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil) async throws -> T {
        let endpoint = try APIEndpoint.configured()
        var url = URLComponents(url: endpoint.url, resolvingAgainstBaseURL: false)!
        url.path = path
        if !query.isEmpty { url.queryItems = query }
        var request = URLRequest(url: url.url!)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpMethod = "POST"
            request.setValue(endpoint.origin, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else {
            let fallback = http.statusCode == 404 ? "The Kinlo API endpoint is unavailable. Contact your administrator." : "Kinlo returned an unexpected response."
            let message = (try? JSONDecoder().decode(Message.self, from: data))?.message ?? fallback
            throw RelayError(message: message, status: http.statusCode)
        }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw RelayError(message: "The Kinlo API sent an unexpected response.", status: 0) }
    }
}
