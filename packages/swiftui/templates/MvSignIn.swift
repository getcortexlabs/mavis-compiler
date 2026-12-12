import AuthenticationServices
import CryptoKit
import Foundation
#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// Where the sessions of a sign in show, and what each keeps until it ends.
@MainActor
final class MvSignIn: NSObject, ASWebAuthenticationPresentationContextProviding,
    ASAuthorizationControllerPresentationContextProviding, ASAuthorizationControllerDelegate {
    static let shared = MvSignIn()
    private var session: ASWebAuthenticationSession?
    private var controller: ASAuthorizationController?
    private var apple: CheckedContinuation<String?, Never>?

    private static func anchor() -> ASPresentationAnchor {
        #if os(iOS)
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        return windows.first(where: \.isKeyWindow) ?? windows.first ?? ASPresentationAnchor()
        #else
        return NSApplication.shared.keyWindow ?? NSApplication.shared.windows.first ?? ASPresentationAnchor()
        #endif
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated { Self.anchor() }
    }

    nonisolated func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        MainActor.assumeIsolated { Self.anchor() }
    }

    func open(_ url: URL, scheme: String) async -> String? {
        await withCheckedContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { callback, _ in
                continuation.resume(returning: callback?.absoluteString)
                _Concurrency.Task { @MainActor in MvSignIn.shared.session = nil }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() {
                self.session = nil
                continuation.resume(returning: nil)
            }
        }
    }

    func withApple() async -> String? {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        return await withCheckedContinuation { continuation in
            apple?.resume(returning: nil)
            apple = continuation
            self.controller = controller
            controller.performRequests()
        }
    }

    private func finish(_ token: String?) {
        apple?.resume(returning: token)
        apple = nil
        controller = nil
    }

    nonisolated func authorizationController(controller: ASAuthorizationController,
                                             didCompleteWithAuthorization authorization: ASAuthorization) {
        let credential = authorization.credential as? ASAuthorizationAppleIDCredential
        let token = credential?.identityToken.flatMap { String(data: $0, encoding: .utf8) }
        MainActor.assumeIsolated { finish(token) }
    }

    nonisolated func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        MainActor.assumeIsolated { finish(nil) }
    }
}

/// Opens a page of a sign in, and gives the link it sends back to the scheme, or nil.
@MainActor
func authenticate(url: String, callbackScheme: String) async -> String? {
    guard let address = URL(string: url) else { return nil }
    return await MvSignIn.shared.open(address, scheme: callbackScheme)
}

/// Signs in with Apple, and gives the identity token, or nil.
@MainActor
func signInWithApple() async -> String? {
    await MvSignIn.shared.withApple()
}

/// Signs in with Google through the iOS client, with PKCE, and gives the ID token, or nil.
@MainActor
func signInWithGoogle(iosClientId: String, webClientId: String) async -> String? {
    let id = iosClientId.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
    let scheme = "com.googleusercontent.apps.\(id)"
    let redirect = "\(scheme):/oauth2redirect"
    let verifier = (0..<64).map { _ in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~".randomElement()! }
        .map(String.init).joined()
    let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    var asked = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
    asked.queryItems = [
        URLQueryItem(name: "client_id", value: iosClientId),
        URLQueryItem(name: "redirect_uri", value: redirect),
        URLQueryItem(name: "response_type", value: "code"),
        URLQueryItem(name: "scope", value: "openid email profile"),
        URLQueryItem(name: "code_challenge", value: challenge),
        URLQueryItem(name: "code_challenge_method", value: "S256"),
    ]
    guard let url = asked.url, let back = await MvSignIn.shared.open(url, scheme: scheme),
          let code = URLComponents(string: back)?.queryItems?.first(where: { $0.name == "code" })?.value
    else { return nil }
    var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
    request.httpMethod = "POST"
    request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    var form = URLComponents()
    form.queryItems = [
        URLQueryItem(name: "code", value: code),
        URLQueryItem(name: "client_id", value: iosClientId),
        URLQueryItem(name: "redirect_uri", value: redirect),
        URLQueryItem(name: "grant_type", value: "authorization_code"),
        URLQueryItem(name: "code_verifier", value: verifier),
    ]
    request.httpBody = form.percentEncodedQuery?.data(using: .utf8)
    guard let (data, _) = try? await URLSession.shared.data(for: request),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return json["id_token"] as? String
}
