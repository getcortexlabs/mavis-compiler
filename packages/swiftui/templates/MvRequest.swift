import CryptoKit
import Foundation
import UniformTypeIdentifiers
import SwiftUI

@MainActor
struct MvRequest: ViewModifier {
    let operation: Operation
    let trigger: Double
    let refreshable: Bool
    @State private var owner = Owner()

    struct Operation {
        let method: String
        let url: String
        let query: String?
        var headers: [(String, String)] = []
        let bodyData: () throws -> Data?
        let receive: (Data) throws -> Void
        let start: () -> Void
        let success: () -> Void
        let fieldError: (String, String) -> Void
        let error: (String) -> Void
    }

    init(method: String, url: String, query: String?, headers: [(String, String)] = [],
         trigger: Double, refreshable: Bool,
         bodyData: @escaping () throws -> Data?, receive: @escaping (Data) throws -> Void,
         start: @escaping () -> Void, success: @escaping () -> Void,
         fieldError: @escaping (String, String) -> Void, error: @escaping (String) -> Void) {
        self.trigger = trigger
        self.refreshable = refreshable
        operation = Operation(method: method, url: url, query: query, headers: headers, bodyData: bodyData, receive: receive,
                              start: start, success: success, fieldError: fieldError, error: error)
    }

    // A call snapshots its arguments before user callbacks can edit the model.
    static func bodyData<T: Encodable>(_ value: T) -> () throws -> Data? {
        let captured: Result<Data, Error>
        do { captured = .success(try JSONEncoder().encode(value)) }
        catch { captured = .failure(error) }
        return { try captured.get() }
    }

    nonisolated static func message(method: String, url: String, query: String?, body: Data?,
                                    headers: [(String, String)] = []) throws -> URLRequest {
        guard var parts = URLComponents(string: url),
              ["http", "https"].contains(parts.scheme?.lowercased() ?? ""),
              parts.host != nil else { throw URLError(.badURL) }
        if let query {
            var items = (parts.queryItems ?? []).filter { $0.name != "q" }
            items.append(URLQueryItem(name: "q", value: query))
            parts.queryItems = items
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let address = parts.url else { throw URLError(.badURL) }
        var outbound = URLRequest(url: address)
        outbound.httpMethod = method
        outbound.cachePolicy = .reloadIgnoringLocalCacheData
        outbound.setValue("application/json", forHTTPHeaderField: "Accept")
        outbound.httpBody = body
        if body != nil { outbound.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        for (name, value) in headers { outbound.setValue(value, forHTTPHeaderField: name) }
        return outbound
    }

    struct Key: Equatable {
        var url: String?
        var query: String?
        var trigger: Double
    }

    @MainActor
    final class Owner {
        private var key: Key?
        private var generation = 0
        private var task: _Concurrency.Task<Void, Never>?

        deinit { task?.cancel() }

        func cancel() {
            generation += 1
            task?.cancel()
            task = nil
        }

        func observe(_ next: Key, _ request: Operation) {
            guard next != key else { return }
            let initial = key == nil
            key = next
            if !initial || request.method == "GET" { _ = run(request) }
        }

        @discardableResult
        func run(_ request: Operation) -> _Concurrency.Task<Void, Never>? {
            generation += 1
            task?.cancel()
            let issued = generation
            request.start()
            guard generation == issued else { return nil }
            let message: URLRequest
            do {
                message = try MvRequest.message(method: request.method, url: request.url, query: request.query,
                                                body: request.bodyData(), headers: request.headers)
            } catch {
                request.error(error.localizedDescription)
                return nil
            }
            // Capture callbacks, not the modifier and its @State owner, for the lifetime of I/O.
            let receive = request.receive, success = request.success
            let fieldError = request.fieldError, failure = request.error
            task = _Concurrency.Task { [weak self] in
                do {
                    let (data, response) = try await URLSession.shared.data(for: message)
                    guard self?.generation == issued, !_Concurrency.Task.isCancelled else { return }
                    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
                    guard (200..<300).contains(http.statusCode) else {
                        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                        if let fields = json?["errors"] as? [String: Any] {
                            for key in fields.keys.sorted() {
                                guard self?.generation == issued else { return }
                                if let text = fields[key] as? String { fieldError(key, text) }
                                else if let first = (fields[key] as? [Any])?.first as? String { fieldError(key, first) }
                            }
                        }
                        guard self?.generation == issued else { return }
                        failure(json?["message"] as? String ?? "HTTP \(http.statusCode)")
                        return
                    }
                    do { try receive(data) }
                    catch { failure("The response does not match the declared JSON type."); return }
                    guard self?.generation == issued else { return }
                    success()
                } catch {
                    guard self?.generation == issued, !_Concurrency.Task.isCancelled else { return }
                    failure(error.localizedDescription)
                }
            }
            return task
        }
    }

    func body(content: Content) -> some View {
        let key = Key(url: operation.method == "GET" ? operation.url : nil, query: operation.query, trigger: trigger)
        let observed = content.onChange(of: key, initial: true) { _, next in owner.observe(next, operation) }
        if refreshable {
            observed.refreshable { await owner.run(operation)?.value }
        } else {
            observed
        }
    }
}

enum MvFetch {
    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    static func send(method: String, url: String, query: String?, body: Data?,
                     headers: [(String, String)] = [], files: [(String, String)] = [],
                     offline: Bool = false) async throws {
        let (body, headers) = try multipart(body, headers, files)
        _ = try await data(method: method, url: url, query: query, body: body, headers: headers, offline: offline)
    }

    static func json<T: Decodable>(_ type: T.Type, method: String, url: String, query: String?,
                                   body: Data?, headers: [(String, String)] = [],
                                   files: [(String, String)] = [], offline: Bool = false) async throws -> T {
        let (body, headers) = try multipart(body, headers, files)
        let data = try await data(method: method, url: url, query: query, body: body, headers: headers, offline: offline)
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw Failure(message: "The response does not match the declared JSON type.") }
    }

    /// A body with files is multipart: each field of the JSON body is a field of its own, a text
    /// as it is and any other value as JSON, and each file is sent under the name of its field.
    private static func multipart(_ body: Data?, _ headers: [(String, String)],
                                  _ files: [(String, String)]) throws -> (Data?, [(String, String)]) {
        if files.isEmpty { return (body, headers) }
        let boundary = "Mavis-\(UUID().uuidString)"
        var form = Data()
        func line(_ text: String) { form.append(Data((text + "\r\n").utf8)) }
        let fields = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        for (name, value) in fields.sorted(by: { $0.key < $1.key }) where !(value is NSNull) {
            let text: String
            if let given = value as? String {
                text = given
            } else if let json = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]) {
                text = String(decoding: json, as: UTF8.self)
            } else { continue }
            line("--\(boundary)")
            line("Content-Disposition: form-data; name=\"\(name)\"")
            line("")
            line(text)
        }
        for (name, address) in files {
            guard let file = URL(string: address), file.isFileURL else {
                throw Failure(message: "\(address) is not the file: URL of a file")
            }
            let contents: Data
            do { contents = try Data(contentsOf: file) }
            catch { throw Failure(message: "\(file.lastPathComponent) cannot be read") }
            let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            line("--\(boundary)")
            line("Content-Disposition: form-data; name=\"\(name)\"; filename=\"\(file.lastPathComponent)\"")
            line("Content-Type: \(type)")
            line("")
            form.append(contents)
            line("")
        }
        line("--\(boundary)--")
        return (form, headers + [("Content-Type", "multipart/form-data; boundary=\(boundary)")])
    }

    /// Where the last answer of an offline request is kept: its file is named after the
    /// request, headers included, so that one session never answers with another's.
    private static func kept(_ message: URLRequest) -> URL? {
        let headers = (message.allHTTPHeaderFields ?? [:]).sorted { $0.key < $1.key }.map { "\($0.key): \($0.value)" }
        let name = ([message.url?.absoluteString ?? ""] + headers).joined(separator: "\n")
        guard let base = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask,
                                                       appropriateFor: nil, create: true) else { return nil }
        let folder = base.appendingPathComponent("Mavis HTTP", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let hash = SHA256.hash(data: Data(name.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appendingPathComponent(hash + ".json")
    }

    private static func data(method: String, url: String, query: String?, body: Data?,
                             headers: [(String, String)], offline: Bool) async throws -> Data {
        let message = try MvRequest.message(method: method, url: url, query: query, body: body, headers: headers)
        let data: Data, response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: message)
        } catch let failure as URLError where offline && failure.code != .cancelled {
            if let file = kept(message), let earlier = try? Data(contentsOf: file) { return earlier }
            throw failure
        }
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else {
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            throw Failure(message: json?["message"] as? String ?? "HTTP \(http.statusCode)")
        }
        if offline, let file = kept(message) { try? data.write(to: file, options: .atomic) }
        return data
    }
}
