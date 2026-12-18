import Foundation

// Framework-free checks work with macOS Command Line Tools (no XCTest installed).
@main enum EndpointSecurityChecks {
    static func rejected(_ value: String?, local: Bool = false) -> Bool {
        do { _ = try APIEndpoint(value, allowLocalHTTP: local); return false }
        catch { return true }
    }
    static func main() throws {
        precondition(rejected(nil) && rejected("http://127.0.0.1:3000") && rejected("http://crm.example.test"))
        let canonical = try APIEndpoint("https://CRM.example.test:443/")
        precondition(canonical.origin == "https://crm.example.test")
        #if !DEBUG
        do { _ = try APIEndpoint.configured(); fatalError("Release must reject an unconfigured bundle") }
        catch {}
        #endif
        print("PASS: release requires configured HTTPS and normalizes the canonical origin")
        _ = try APIEndpoint("http://127.0.0.1:3000", allowLocalHTTP: true)
        for host in ["localhost", "127.0.0.1.evil.test", "crm.example.test", "192.168.1.1"] {
            precondition(rejected("http://\(host):3000", local: true))
        }
        print("PASS: development HTTP is literal loopback only")
        for value in ["https://user:pw@crm.example.test", "https://crm.example.test/path", "https://crm.example.test?token=secret", "https://crm.example.test#fragment", "file:///tmp/secrets", "https://crm.example.test:0"] {
            precondition(rejected(value))
        }
        print("PASS: credentials, non-origin components and invalid ports are rejected")
    }
}
