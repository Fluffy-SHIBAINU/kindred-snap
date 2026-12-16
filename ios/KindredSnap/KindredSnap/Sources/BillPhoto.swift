import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

// The bill photo way into Fast Scan (BILL_PHOTO), the web's own steps (src/components/snap/HospitalPicker.tsx and
// BillPhotoSteps.tsx): consent, asked each time before the photo leaves the phone; the read; the check of what was read;
// then the same start as a pick, which keeps the photo with the new case. The list stays one tap away throughout.

/// The words, PHOTO_TEXT and PHOTO_ERRORS in src/lib/billPhotoText.ts word for word (tests/billPhotoText.test.ts).
enum PhotoText {
    static let offer = "Or read the hospital and amount from a photo of the bill."
    static let offerButton = "Use a photo of the bill"
    static let consentTitle = "Before We Read Your Photo"
    static let consentRead = "Google's AI service, Gemini, reads the photo: the hospital's name and address, the amount owed, and the statement date. You check each one next."
    static let consentKeep = "If you start a scan, we keep the photo in your account until you delete the scan or your account. Google keeps it for a limited time to prevent misuse, not to improve its products."
    static let takePhoto = "Agree and take a photo"
    static let choosePhoto = "Agree and choose a photo"
    static let useList = "Use the list instead"
    static let reading = "Reading the bill"
    static let confirmTitle = "Check What We Read"
    static let confirmLead = "Change anything that is wrong."
    static let hospitalLabel = "Hospital"
    static let amountLabel = "Amount owed"
    static let dateLabel = "Statement date"
    static let confirmButton = "Continue"
    static let otherHospital = "Choose a different hospital"
    static let pickPrinted = "Choose the hospital that sent this bill. We searched for the name printed on it."
    static let pickPlain = "Choose the hospital that sent this bill."
    static let cameraDenied = "Kindred Snap can't use the camera. You can allow it in Settings, choose a photo instead, or choose the hospital from the list."
    static let openSettings = "Open Settings"

    static let errors: [String: String] = [
        "unreadable": "We couldn't read this photo. Try a clearer photo, or choose the hospital from the list.",
        "failed": "Reading the photo didn't work just now. Choose the hospital from the list, or try again later.",
        "limit": "You've read as many photos as we allow today. Choose the hospital from the list.",
        "type": "This file isn't a photo we can read. Choose a photo, or choose the hospital from the list.",
        "too_large": "This photo is too large. Try another photo, or choose the hospital from the list.",
        "location": "This photo still holds where it was taken. Try again, or choose the hospital from the list.",
        "open": "This photo could not be opened. Try another photo, or choose the hospital from the list.",
        "amount": "Enter the amount like 1,234.56, or leave it empty.",
        "date": "Enter the statement date, or leave it empty.",
        "consent": "Reading the photo needs your yes first.",
    ]

    /// A refusal's line; an unknown code is the plain failure.
    static func error(_ code: String) -> String { errors[code] ?? errors["failed"]! }
}

/// POST /api/v1/scan/photo: what was read (each value nil or empty when not read), the server's match, and the list's search.
struct PhotoRead: Decodable, Equatable {
    let hospitalName: String?
    let hospitalAddress: String?
    let hospitalState: String?
    let amount: String
    let statementDate: String?
    let match: Hospital?
    let query: String
}

enum PhotoReadResult: Equatable {
    case read(PhotoRead)
    case refused(String)
}

enum PhotoStart: Equatable {
    case next(String)
    case refused(PickerRefusal)
    case error(String)
}

/// Where a read leads: one clear match goes to the check; none or more than one opens the list with the printed name.
enum PhotoFlow: Equatable {
    case confirm(Hospital)
    case pick(query: String)

    static func after(_ r: PhotoRead) -> PhotoFlow {
        if let h = r.match { return .confirm(h) }
        return .pick(query: r.query)
    }
}

/// The photo made ready to send: drawn again into a new JPEG, so the location and every other tag the camera wrote are
/// gone (only pixels are drawn), small enough for the server (MAX_PHOTO_BYTES 3.5 MB, under Vercel's 4.5 MB request
/// limit), with the photo's own orientation applied. HEIC from the library opens as any UIImage does.
enum PhotoPrep {
    static let targetBytes = 3_000_000
    static let steps: [(side: CGFloat, quality: CGFloat)] = [(2400, 0.85), (2000, 0.8), (1600, 0.75), (1200, 0.7)]

    static func jpeg(_ image: UIImage) -> Data? {
        let w = image.size.width, h = image.size.height
        guard w > 0, h > 0 else { return nil }
        for step in steps {
            let scale = min(1, step.side / max(w, h))
            let size = CGSize(width: max(1, (w * scale).rounded()), height: max(1, (h * scale).rounded()))
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let drawn = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
                UIColor.white.setFill()
                ctx.fill(CGRect(origin: .zero, size: size))
                image.draw(in: CGRect(origin: .zero, size: size))
            }
            if let data = drawn.jpegData(compressionQuality: step.quality), data.count <= targetBytes { return data }
        }
        return nil
    }

    static func upload(_ jpeg: Data) -> Upload { Upload(data: jpeg, filename: "photo.jpg", mimeType: "image/jpeg", field: "photo") }
}

/// What "Take a photo" does for the camera's permission: open it, ask first, or say how to allow it. No camera (the
/// Simulator) offers no camera button at all.
enum CameraGate: Equatable {
    case open, ask, denied, none

    static func of(_ status: AVAuthorizationStatus, available: Bool) -> CameraGate {
        guard available else { return .none }
        switch status {
        case .authorized: return .open
        case .notDetermined: return .ask
        default: return .denied
        }
    }

    static var current: CameraGate {
        of(AVCaptureDevice.authorizationStatus(for: .video), available: UIImagePickerController.isSourceTypeAvailable(.camera))
    }
}

/// The system camera, one photo.
struct CameraPicker: UIViewControllerRepresentable {
    let done: (UIImage?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }

    func updateUIViewController(_ c: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let done: (UIImage?) -> Void
        init(done: @escaping (UIImage?) -> Void) { self.done = done }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            done(info[.originalImage] as? UIImage)
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
    }
}

// MARK: Views

private func pad(@ViewBuilder _ content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 16) { content() }.padding(.horizontal, 24).padding(.bottom, 16)
}

/// Consent, each time: what is sent, to whom, what is read and how long it is kept. A photo taken or chosen is the yes.
/// The library picker runs outside the app (PhotosPicker): it needs no photo library permission.
struct PhotoConsentView: View {
    let line: String?
    let takePhoto: () -> Void
    let chosen: (UIImage?) -> Void
    let useList: () -> Void
    @State private var item: PhotosPickerItem?

    var body: some View {
        Shell {
            pad {
                FlowRow(step: 1)
                Text(PhotoText.consentTitle).h1().padding(.vertical, 4)
                Text(PhotoText.consentRead).snapFont(.body, .md)
                Text(PhotoText.consentKeep).snapFont(.body, .md)
                if let line {
                    Text(line).snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.ink).modifier(HapticOnAppear(.error))
                    if line == PhotoText.cameraDenied {
                        Button(PhotoText.openSettings) {
                            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                        }
                        .buttonStyle(.secondary)
                    }
                }
                TalkToPerson()
            }
        } bar: {
            ActionBar {
                if CameraGate.current != .none {
                    Button(PhotoText.takePhoto, action: takePhoto).buttonStyle(.primary)
                    PhotosPicker(PhotoText.choosePhoto, selection: $item, matching: .images).buttonStyle(.secondary)
                } else {
                    PhotosPicker(PhotoText.choosePhoto, selection: $item, matching: .images).buttonStyle(.primary)
                }
                Button(PhotoText.useList, action: useList).buttonStyle(.textAction)
            }
        }
        .onChange(of: item) { _, picked in
            guard let picked else { return }
            item = nil
            Task {
                let data = try? await picked.loadTransferable(type: Data.self)
                chosen(data.flatMap(UIImage.init(data:)))
            }
        }
    }
}

/// The read in progress (up to 30 s): the list is one tap away; the read already sent still counts.
struct PhotoReadingView: View {
    let useList: () -> Void

    var body: some View {
        Shell {
            pad {
                FlowRow(step: 1)
                HStack(spacing: 10) {
                    ProgressView().tint(Palette.ink)
                    Text(PhotoText.reading).snapFont(.body, .lg)
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.updatesFrequently)
            }
        } bar: {
            ActionBar {
                Button(PhotoText.useList, action: useList).buttonStyle(.textAction)
            }
        }
    }
}

/// What was read, for the person to check and change. Nothing is stored before "Continue".
struct PhotoConfirmView: View {
    let hospital: Hospital
    @Binding var amount: String
    @Binding var date: String
    let line: String?
    let pending: Bool
    let submit: () -> Void
    let other: () -> Void

    var body: some View {
        Shell {
            pad {
                FlowRow(step: 1)
                Text(PhotoText.confirmTitle).h1().padding(.vertical, 4)
                Text(PhotoText.confirmLead).snapFont(.body, .lg)
                VStack(alignment: .leading, spacing: 2) {
                    Text(PhotoText.hospitalLabel).small()
                    Text(hospital.name).snapFont(.body, .md, weight: 500)
                    Text("\(hospital.city), \(hospital.state)").small()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: Radius.input).fill(Palette.glass))
                .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(Palette.rule))
                .accessibilityElement(children: .combine)
                FieldView(label: PhotoText.amountLabel, text: $amount, numeric: true, decimal: true)
                FieldView(label: PhotoText.dateLabel, text: $date, placeholder: "YYYY-MM-DD")
                if let line { Text(line).snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.ink).modifier(HapticOnAppear(.error)) }
                TalkToPerson()
            }
        } bar: {
            ActionBar {
                Button(action: submit) { Busy(label: PhotoText.confirmButton, pending: pending ? PhotoText.confirmButton : nil) }
                    .buttonStyle(.primary).disabled(pending)
                Button(PhotoText.otherHospital, action: other).buttonStyle(.textAction)
            }
        }
    }
}
