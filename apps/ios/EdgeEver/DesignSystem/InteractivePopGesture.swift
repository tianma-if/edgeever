import ObjectiveC
import SwiftUI
import UIKit

/// Restores UIKit's left-edge interactive pop gesture on a `NavigationStack`
/// whose navigation bar is hidden (`.navigationBarHidden(true)` / `.toolbar(.hidden, for: .navigationBar)`).
@MainActor
final class InteractivePopGestureController: NSObject, UIGestureRecognizerDelegate {
    private static var associatedKey: UInt8 = 0
    private weak var navigationController: UINavigationController?

    init(navigationController: UINavigationController) {
        self.navigationController = navigationController
        super.init()
    }

    static func attach(to navigationController: UINavigationController) {
        let controller: InteractivePopGestureController
        if let existing = objc_getAssociatedObject(navigationController, &associatedKey) as? InteractivePopGestureController {
            controller = existing
        } else {
            controller = InteractivePopGestureController(navigationController: navigationController)
            objc_setAssociatedObject(
                navigationController,
                &associatedKey,
                controller,
                .OBJC_ASSOCIATION_RETAIN_NONATOMIC
            )
        }
        guard let popGesture = navigationController.interactivePopGestureRecognizer else { return }
        popGesture.isEnabled = true
        if popGesture.delegate !== controller {
            popGesture.delegate = controller
        }
    }

    static func shouldBeginPop(viewControllerCount: Int, hasActiveTransition: Bool) -> Bool {
        viewControllerCount > 1 && !hasActiveTransition
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let navigationController else { return false }
        return Self.shouldBeginPop(
            viewControllerCount: navigationController.viewControllers.count,
            hasActiveTransition: navigationController.transitionCoordinator != nil
        )
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        guard let navigationController,
              gestureRecognizer === navigationController.interactivePopGestureRecognizer,
              Self.shouldBeginPop(
                  viewControllerCount: navigationController.viewControllers.count,
                  hasActiveTransition: navigationController.transitionCoordinator != nil
              )
        else { return false }
        return otherGestureRecognizer is UIPanGestureRecognizer
    }
}

/// Pure geometry helper for custom left-edge swipe-back on non-pushed views (e.g. `SettingsView`).
enum EdgeSwipeBackGesture {
    static let edgeZoneWidth: CGFloat = 28
    static let triggerDistance: CGFloat = 68
    static let predictedTriggerDistance: CGFloat = 128

    static func isEligibleStart(x: CGFloat) -> Bool {
        x >= 0 && x <= edgeZoneWidth
    }

    static func isHorizontalSwipe(translation: CGSize) -> Bool {
        translation.width > 12 && translation.width > abs(translation.height) * 1.4
    }

    static func shouldComplete(translation: CGSize, predictedEndTranslation: CGSize) -> Bool {
        guard translation.width > 0 else { return false }
        return translation.width >= triggerDistance || predictedEndTranslation.width >= predictedTriggerDistance
    }
}

private struct InteractivePopGestureEnabler: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> EnablerViewController {
        EnablerViewController()
    }

    func updateUIViewController(_ uiViewController: EnablerViewController, context: Context) {
        uiViewController.attachIfNeeded()
    }

    @MainActor
    final class EnablerViewController: UIViewController {
        override func didMove(toParent parent: UIViewController?) {
            super.didMove(toParent: parent)
            attachIfNeeded()
        }

        override func viewWillAppear(_ animated: Bool) {
            super.viewWillAppear(animated)
            attachIfNeeded()
        }

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            attachIfNeeded()
        }

        func attachIfNeeded() {
            guard let nav = navigationController ?? parent?.navigationController else { return }
            InteractivePopGestureController.attach(to: nav)
        }
    }
}

extension View {
    /// Re-enables the standard iOS left-edge swipe-back gesture inside a `NavigationStack`
    /// even when the navigation bar is hidden.
    func enableInteractivePopGesture() -> some View {
        background(
            InteractivePopGestureEnabler()
                .frame(width: 0, height: 0)
                .allowsHitTesting(false)
        )
    }
}
