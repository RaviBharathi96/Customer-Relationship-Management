import Foundation

struct APIEndpoint {
    let origin: String
    let url: URL

    init(_ value: String?, allowLocalHTTP: Bool = false) throws {
        guard let value, !value.isEmpty,
              var parts = URLComponents(string: value),
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/",
              parts.port.map({ (1...65535).contains($0) }) ?? true
        else { throw RelayError(message: "This build needs a valid, credential-free Kinlo API origin.", status: 0) }
        let scheme = parts.scheme?.lowercased()
        let local = ["127.0.0.1", "::1", "[::1]"].contains(host.lowercased())
        guard scheme == "https" || (scheme == "http" && allowLocalHTTP && local) else {
            throw RelayError(message: "Kinlo requires HTTPS. HTTP is allowed only for explicit loopback development builds.", status: 0)
        }
        parts.scheme = scheme
        parts.host = host.lowercased()
        parts.path = ""
        if (scheme == "https" && parts.port == 443) || (scheme == "http" && parts.port == 80) { parts.port = nil }
        guard let url = parts.url, let origin = parts.string else {
            throw RelayError(message: "Invalid Kinlo API origin.", status: 0)
        }
        self.url = url
        self.origin = origin
    }

    static func configured() throws -> APIEndpoint {
        #if DEBUG
        return try APIEndpoint(Bundle.main.object(forInfoDictionaryKey: "KinloAPIOrigin") as? String ?? "http://127.0.0.1:3000", allowLocalHTTP: true)
        #else
        return try APIEndpoint(Bundle.main.object(forInfoDictionaryKey: "KinloAPIOrigin") as? String)
        #endif
    }
}
