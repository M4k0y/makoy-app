import Foundation
import SwiftUI

enum MakoyLocal {
    static let base = URL(string: "http://127.0.0.1:8765")!
    static let home = FileManager.default.homeDirectoryForCurrentUser
    static let vault = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs/Makoy/Cerebro")
    static let extConfig = URL(fileURLWithPath: "/Volumes/EXT/Sistema/Scripts/config.json")
    static let session = URLSession(configuration: .ephemeral, delegate: LocalOnly(), delegateQueue: nil)

    final class LocalOnly: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    static func request(_ path: String, body: [String: Any]? = nil, timeout: Double = 5) async throws -> Any {
        var request = URLRequest(url: base.appendingPathComponent(path), timeoutInterval: timeout)
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: request)
        let object = try? JSONSerialization.jsonObject(with: data)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status), let object else {
            throw Failure(message: (object as? [String: Any])?["detail"] as? String ?? "Makoy respondió con HTTP \(status).")
        }
        return object
    }

    static func rows(_ object: Any?, _ key: String) -> [[String: Any]] {
        (object as? [String: Any])?[key] as? [[String: Any]] ?? []
    }

    static func config() -> [String: Any] {
        guard let data = try? Data(contentsOf: extConfig) else { return [:] }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }

    static func capture(_ text: String) throws {
        let folder = vault.appendingPathComponent("Bandeja")
        let name = "Captura \(UUID().uuidString.prefix(12)).md"
        try (text + "\n").write(to: folder.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }
}


enum MakoyAppearance {
    static let graphite = Color(red: 11 / 255, green: 11 / 255, blue: 12 / 255)
    static let warmWhite = Color(red: 242 / 255, green: 241 / 255, blue: 238 / 255)
    static let orange = Color(red: 1, green: 122 / 255, blue: 69 / 255)
}
