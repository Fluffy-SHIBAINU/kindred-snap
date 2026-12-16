import SwiftUI

/// The web's DELETE_SCAN_TEXT (src/lib/deleteScanText.ts), word for word; tests/billPhotoText.test.ts holds the two together.
/// "Your scan was deleted." is not here: Account shows the server's profile message.
/// Proposed 2026-12-16, for the owner's approval.
enum DeleteScanText {
    static let action = "Delete this scan"
    static let withPhoto = "This deletes the photo of your bill, what we read from it, and your answers. A scan you already used stays used. We keep the hospital's name, the date, and a log of actions."
    static let withoutPhoto = "This deletes your answers. A scan you already used stays used. We keep the hospital's name, the date, and a log of actions."
    static let undone = "It cannot be undone."
    static let failed = "Your scan was not deleted. Try again."
}

extension AppModel {
    /// POST /api/v1/cases/<id>/delete, the web's deleteCaseAction. Deleted (or deleted already): Account, as the only
    /// screen, with "Your scan was deleted." (the server's profile message); nothing of the scan stays in the history to
    /// swipe back to. Not deleted: the line to show, and the case stays where it is so the person can try again.
    func deleteScan(_ id: String) async -> String? {
        do {
            let next = try await api.act(id, "delete")
            // the answers typed and kept in memory for this case go with it
            scanDrafts[id] = nil
            scanRejections[id] = nil
            path = []
            open(next ?? "/account?profile=scan_deleted")
            return nil
        } catch APIError.unauthenticated {
            noteSignedOut()
            return DeleteScanText.failed
        } catch APIError.offline {
            return Copy.offline
        } catch {
            return DeleteScanText.failed
        }
    }
}

/// "Delete this scan", on a Fast Scan case's questions, 4a, 4b (and the answer in 4b's place) and answer screens: built
/// as Account's DeleteAccountSection, a text action that opens what goes and what stays, then one outlined button.
struct DeleteScanSection: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce
    let id: String
    let photo: Bool
    @State private var open = false
    @State private var pending = false
    @State private var message: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button { withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { open.toggle() } } label: { Text(DeleteScanText.action) }
                .buttonStyle(.textAction)
                .accessibilityValue(open ? "Expanded" : "Collapsed")
                .sensoryFeedback(.selection, trigger: open)
            if open {
                VStack(alignment: .leading, spacing: 12) {
                    Text(photo ? DeleteScanText.withPhoto : DeleteScanText.withoutPhoto).snapFont(.body, .sm).fixedSize(horizontal: false, vertical: true)
                    Text(DeleteScanText.undone).snapFont(.body, .sm)
                    Button {
                        guard !pending else { return }
                        pending = true
                        message = nil
                        Task {
                            message = await app.deleteScan(id)
                            pending = false
                        }
                    } label: {
                        Busy(label: DeleteScanText.action, pending: pending ? DeleteScanText.action : nil)
                            .snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, minHeight: 56)
                            .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(Palette.ink))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress()).disabled(pending)
                    .accessibilityIdentifier("delete-scan")
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper2))
                .transition(Motion.appear(reduce: reduce))
            }
            if let message {
                Text(message).snapFont(.body, .sm).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, alignment: .leading)
                    .transition(.opacity)
                    .modifier(HapticOnAppear(.error))
            }
        }
    }
}
