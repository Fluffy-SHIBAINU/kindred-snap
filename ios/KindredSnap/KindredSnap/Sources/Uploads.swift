import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Where a document comes from: the camera, the photo library or Files. Each ends in one `Upload`.
enum UploadSource { case camera, photos, files }

enum UploadPrep {
    /// The longest side a camera photo keeps. A whole page stays readable and the file stays well under the limit.
    static let maxSide: CGFloat = 2400

    /// A camera photo as JPEG, scaled down when it is larger than the limit needs.
    static func jpeg(_ image: UIImage) -> Upload? {
        let side = max(image.size.width, image.size.height)
        let scale = side > maxSide ? maxSide / side : 1
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let scaled = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let data = scaled.jpegData(compressionQuality: 0.8) else { return nil }
        return Upload(data: data, filename: "photo.jpg", mimeType: "image/jpeg")
    }

    /// A picked photo: its own bytes when JPEG or PNG (the same file the reader chose), else re-encoded as JPEG.
    static func photo(_ data: Data, type: UTType?) -> Upload? {
        if type?.conforms(to: .jpeg) == true { return Upload(data: data, filename: "photo.jpg", mimeType: "image/jpeg") }
        if type?.conforms(to: .png) == true { return Upload(data: data, filename: "photo.png", mimeType: "image/png") }
        return UIImage(data: data).flatMap(jpeg)
    }

    /// A file from Files: a PDF or an image, as it is.
    static func file(_ url: URL) -> Upload? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return nil }
        let type = UTType(filenameExtension: url.pathExtension)
        let mime = type?.preferredMIMEType ?? "application/octet-stream"
        return Upload(data: data, filename: url.lastPathComponent, mimeType: mime)
    }
}

/// Presents a source and hands back the upload. `source` is set by a button and cleared when the sheet closes.
struct UploadSheets: ViewModifier {
    @Binding var source: UploadSource?
    let picked: (Upload?) -> Void
    @State private var photoItem: PhotosPickerItem?

    func body(content: Content) -> some View {
        content
            .fullScreenCover(isPresented: binding(.camera)) {
                CameraView { image in
                    source = nil
                    if let image { picked(UploadPrep.jpeg(image)) }
                }
                .ignoresSafeArea()
            }
            .photosPicker(isPresented: binding(.photos), selection: $photoItem, matching: .images)
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                photoItem = nil
                Task {
                    let data = try? await item.loadTransferable(type: Data.self)
                    picked(data.flatMap { UploadPrep.photo($0, type: item.supportedContentTypes.first) })
                }
            }
            .fileImporter(isPresented: binding(.files), allowedContentTypes: [.pdf, .image]) { result in
                if case .success(let url) = result { picked(UploadPrep.file(url)) }
            }
    }

    private func binding(_ s: UploadSource) -> Binding<Bool> {
        Binding(get: { source == s }, set: { if !$0, source == s { source = nil } })
    }
}

extension View {
    func uploadSheets(_ source: Binding<UploadSource?>, picked: @escaping (Upload?) -> Void) -> some View {
        modifier(UploadSheets(source: source, picked: picked))
    }
}

/// "Take photo": the camera, or the photo library on a device without one (the simulator), as a browser's file input does.
func cameraOrLibrary() -> UploadSource {
    UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photos
}

struct CameraView: UIViewControllerRepresentable {
    let done: (UIImage?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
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
