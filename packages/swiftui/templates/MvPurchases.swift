import Foundation
import StoreKit

/// The products of the App Store that the app sells, and the transactions it finishes.
@MainActor
enum MvPurchases {
    private static var products: [String: Product] = [:]
    private static var listening: _Concurrency.Task<Void, Never>?

    /// Finishes each transaction that comes while the app runs, as one bought on another device.
    static func listen() {
        guard listening == nil else { return }
        listening = _Concurrency.Task.detached {
            for await update in Transaction.updates {
                if case .verified(let transaction) = update { await transaction.finish() }
            }
        }
    }

    static func product(_ id: String) async -> Product? {
        listen()
        if let known = products[id] { return known }
        guard let found = try? await Product.products(for: [id]).first else { return nil }
        products[id] = found
        return found
    }
}

/// The price of a product as the person's store writes it, or nil.
@MainActor
func productPrice(productId: String) async -> String? {
    await MvPurchases.product(productId)?.displayPrice
}

/// Buys a product, and gives whether it was bought.
@MainActor
func purchase(productId: String, consume: Bool = false) async -> Bool {
    guard let product = await MvPurchases.product(productId),
          let result = try? await product.purchase(),
          case .success(let verification) = result,
          case .verified(let transaction) = verification
    else { return false }
    await transaction.finish()
    return true
}

/// Whether the person owns a product, or a subscription of it is active.
@MainActor
func isPurchased(productId: String) async -> Bool {
    MvPurchases.listen()
    for await entitlement in Transaction.currentEntitlements {
        if case .verified(let transaction) = entitlement, transaction.productID == productId,
           transaction.revocationDate == nil {
            return true
        }
    }
    return false
}

/// Brings back what the person bought on another device, and gives whether the store answered.
@MainActor
func restorePurchases() async -> Bool {
    do {
        try await AppStore.sync()
        return true
    } catch {
        return false
    }
}
