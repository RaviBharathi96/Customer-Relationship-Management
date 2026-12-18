import Foundation

struct RelayError: LocalizedError {
    let message: String
    let status: Int
    var errorDescription: String? { message }
}
