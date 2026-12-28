import SwiftUI
import UIKit

private final class GradientFabUIButton: UIButton {
    private let gradientLayer = CAGradientLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        gradientLayer.colors = [
            UIColor(red: 0x36 / 255.0, green: 0xD9 / 255.0, blue: 0x8E / 255.0, alpha: 1).cgColor,
            UIColor(red: 0x12 / 255.0, green: 0xC5 / 255.0, blue: 0x78 / 255.0, alpha: 1).cgColor,
        ]
        gradientLayer.startPoint = CGPoint(x: 0, y: 0)
        gradientLayer.endPoint = CGPoint(x: 1, y: 1)
        layer.insertSublayer(gradientLayer, at: 0)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        gradientLayer.frame = bounds
        gradientLayer.cornerRadius = min(bounds.width, bounds.height) / 2
    }
}

/// UIKit pencil FAB — WKWebView routinely steals hits from SwiftUI buttons in overlays.
struct EditFabButton: UIViewRepresentable {
    var accessibilityLabel: String
    var action: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(action: action)
    }

    func makeUIView(context: Context) -> UIButton {
        let button = GradientFabUIButton(type: .system)
        var config = UIButton.Configuration.plain()
        config.image = UIImage(systemName: "pencil", withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold))
        config.baseForegroundColor = .white
        config.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 14, bottom: 14, trailing: 14)
        button.configuration = config
        button.layer.shadowColor = UIColor(AppTheme.newNoteFabShadow).resolvedColor(with: button.traitCollection).cgColor
        button.layer.shadowOpacity = 1.0
        button.layer.shadowRadius = 8
        button.layer.shadowOffset = CGSize(width: 0, height: 4)
        button.accessibilityLabel = accessibilityLabel
        button.accessibilityIdentifier = DetailMemoChrome.editFab
        button.addTarget(context.coordinator, action: #selector(Coordinator.tapped), for: .touchUpInside)
        // Always on top of sibling UIKit views inside the same hierarchy.
        button.layer.zPosition = 10_000
        return button
    }

    func updateUIView(_ button: UIButton, context: Context) {
        context.coordinator.action = action
        button.accessibilityLabel = accessibilityLabel
        button.layer.shadowColor = UIColor(AppTheme.newNoteFabShadow).resolvedColor(with: button.traitCollection).cgColor
    }

    final class Coordinator: NSObject {
        var action: () -> Void
        init(action: @escaping () -> Void) { self.action = action }
        @objc func tapped() { action() }
    }
}
