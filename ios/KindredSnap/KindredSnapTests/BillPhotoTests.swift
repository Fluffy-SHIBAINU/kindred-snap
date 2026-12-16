import AVFoundation
import ImageIO
import UIKit
import UniformTypeIdentifiers
import XCTest
@testable import KindredSnap

/// The bill photo steps (BILL_PHOTO), the app's half: the switch from Home's reply, the photo made ready on the phone
/// (location gone, small enough), the server's answers, where a read leads, and the camera permission. Made-up images only.
final class BillPhotoTests: XCTestCase {
    private func client() -> APIClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return APIClient(baseURL: URL(string: "http://127.0.0.1:3102")!, token: { "tok" }, configuration: config)
    }

    override func setUp() {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.lastRequest = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
    }

    /// A plain drawn image, saved as a JPEG that carries an invented GPS position (open ocean), as a camera would write it.
    private func photoWithLocation(width: Int = 600, height: Int = 800) throws -> Data {
        let image = UIGraphicsImageRenderer(size: CGSize(width: width, height: height)).image { ctx in
            UIColor.white.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
            UIColor.black.setFill(); ctx.fill(CGRect(x: 40, y: 40, width: width - 80, height: 40))
        }
        let out = NSMutableData()
        let dest = try XCTUnwrap(CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil))
        let gps: [CFString: Any] = [kCGImagePropertyGPSLatitude: 12.5, kCGImagePropertyGPSLatitudeRef: "N", kCGImagePropertyGPSLongitude: 123.75, kCGImagePropertyGPSLongitudeRef: "W"]
        CGImageDestinationAddImage(dest, try XCTUnwrap(image.cgImage), [kCGImagePropertyGPSDictionary: gps] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
        return out as Data
    }

    private func properties(_ data: Data) throws -> [CFString: Any] {
        let src = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        return try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any])
    }

    func testTheSwitchComesFromHomesReplyAndAnOlderServerMeansOff() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "HomeReply", withExtension: "json"))
        XCTAssertEqual(try APIClient.decoder.decode(HomeData.self, from: Data(contentsOf: url)).billPhoto, false)
        let older = #"{"signedIn":false,"fastScan":true,"home":{"title":"t","titleAccent":"a","lead":"l","guarantee":"g","entry":"e","closed":"c","stepsLabel":"s","steps":[]}}"#
        XCTAssertNil(try APIClient.decoder.decode(HomeData.self, from: Data(older.utf8)).billPhoto)
    }

    func testThePhotoIsDrawnAgainWithoutItsLocation() throws {
        let original = try photoWithLocation()
        XCTAssertNotNil(try properties(original)[kCGImagePropertyGPSDictionary], "the made-up photo carries a location to begin with")
        let jpeg = try XCTUnwrap(PhotoPrep.jpeg(try XCTUnwrap(UIImage(data: original))))
        XCTAssertEqual(Array(jpeg.prefix(3)), [0xFF, 0xD8, 0xFF])
        XCTAssertNil(try properties(jpeg)[kCGImagePropertyGPSDictionary])
        XCTAssertLessThanOrEqual(jpeg.count, PhotoPrep.targetBytes)
    }

    func testALargePhotoIsShrunkToTheLongSide() throws {
        let big = UIGraphicsImageRenderer(size: CGSize(width: 4000, height: 3000), format: { let f = UIGraphicsImageRendererFormat(); f.scale = 1; return f }()).image { ctx in
            UIColor.gray.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 4000, height: 3000))
        }
        let jpeg = try XCTUnwrap(PhotoPrep.jpeg(big))
        let p = try properties(jpeg)
        XCTAssertEqual(p[kCGImagePropertyPixelWidth] as? Int, 2400)
        XCTAssertEqual(p[kCGImagePropertyPixelHeight] as? Int, 1800)
    }

    func testThePhotoGoesAsTheFieldPhotoWithConsent() {
        let body = APIClient.multipart(fields: [("consent", "yes")], upload: PhotoPrep.upload(Data([0xFF, 0xD8, 0xFF])), boundary: "b")
        let text = String(decoding: body, as: UTF8.self)
        XCTAssertTrue(text.contains("name=\"consent\"\r\n\r\nyes"))
        XCTAssertTrue(text.contains("name=\"photo\"; filename=\"photo.jpg\"\r\nContent-Type: image/jpeg"))
    }

    func testAReadsAnswers() throws {
        let read = #"{"screen":"photo","hospitalName":"Synthetic Test Hospital","hospitalAddress":null,"hospitalState":"WA","amount":"466.00","statementDate":"2026-11-30","match":{"ccn":"990001","name":"Synthetic Test Hospital","city":"Testville","state":"WA"},"query":""}"#
        guard case .read(let r) = try APIClient.photoRead(Data(read.utf8), status: 200) else { return XCTFail() }
        XCTAssertEqual(r.amount, "466.00")
        XCTAssertEqual(PhotoFlow.after(r), .confirm(Hospital(ccn: "990001", name: "Synthetic Test Hospital", city: "Testville", state: "WA")))
        for code in ["unreadable", "limit", "type", "too_large", "location", "consent", "failed"] {
            XCTAssertEqual(try APIClient.photoRead(Data(#"{"error":"\#(code)"}"#.utf8), status: 422), .refused(code))
        }
        XCTAssertEqual(try APIClient.photoRead(Data("<html>".utf8), status: 500), .refused("failed"))
        XCTAssertThrowsError(try APIClient.photoRead(Data(), status: 404)) { XCTAssertEqual($0 as? APIError, .notFound) }
        XCTAssertThrowsError(try APIClient.photoRead(Data(), status: 401)) { XCTAssertEqual($0 as? APIError, .unauthenticated) }
    }

    func testNoMatchOrMoreThanOneOpensTheListWithThePrintedName() throws {
        let none = #"{"screen":"photo","hospitalName":"Twin Synthetic Hospital","hospitalAddress":null,"hospitalState":null,"amount":"","statementDate":null,"match":null,"query":"Twin Synthetic Hospital"}"#
        guard case .read(let r) = try APIClient.photoRead(Data(none.utf8), status: 200) else { return XCTFail() }
        XCTAssertEqual(PhotoFlow.after(r), .pick(query: "Twin Synthetic Hospital"))
    }

    func testAStartsAnswers() throws {
        XCTAssertEqual(try APIClient.photoStart(Data(#"{"next":"/case/c9/questions"}"#.utf8), status: 200), .next("/case/c9/questions"))
        let refused = #"{"screen":"scan","hospitalName":"Synthetic Test Hospital","answer":{"key":"cant","screen":"6f","titleKey":"cant.title","bodyKey":"cant.body","reasons":[],"footKey":"cant.nothingCharged","usesScan":false,"caseReview":false}}"#
        guard case .refused(let r) = try APIClient.photoStart(Data(refused.utf8), status: 200) else { return XCTFail() }
        XCTAssertEqual(r.answer?.key, "cant")
        XCTAssertEqual(try APIClient.photoStart(Data(#"{"error":"amount"}"#.utf8), status: 400), .error("amount"))
        XCTAssertThrowsError(try APIClient.photoStart(Data(), status: 404))
    }

    func testTheCallsGoToTheirRoutes() async throws {
        StubProtocol.reply = (429, #"{"error":"limit"}"#)
        let result = try await client().readPhoto(Data([0xFF, 0xD8, 0xFF]))
        XCTAssertEqual(result, .refused("limit"))
        StubProtocol.reply = (200, #"{"next":"/case/c9/questions"}"#)
        let start = try await client().startFromPhoto(ccn: "990001", jpeg: Data([0xFF, 0xD8, 0xFF]), amount: "466.00", statementDate: "")
        XCTAssertEqual(start, .next("/case/c9/questions"))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/scan/photo", "/api/v1/scan"])
    }

    func testCameraPermission() {
        XCTAssertEqual(CameraGate.of(.authorized, available: true), .open)
        XCTAssertEqual(CameraGate.of(.notDetermined, available: true), .ask)
        XCTAssertEqual(CameraGate.of(.denied, available: true), .denied)
        XCTAssertEqual(CameraGate.of(.restricted, available: true), .denied)
        XCTAssertEqual(CameraGate.of(.authorized, available: false), .none)
    }

    func testEveryRefusalHasALineAndAnUnknownOneIsThePlainFailure() {
        for code in ["unreadable", "failed", "limit", "type", "too_large", "location", "open", "amount", "date", "consent"] {
            XCTAssertNotNil(PhotoText.errors[code], code)
        }
        XCTAssertEqual(PhotoText.error("something new"), PhotoText.errors["failed"])
    }

    func testTheCameraPurposeStringIsSet() throws {
        let text = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") as? String)
        XCTAssertTrue(text.contains("bill"))
    }

    /// After a photo start the server's questions screen carries the confirmed amount; the app's form opens with it.
    func testTheQuestionsFormOpensWithTheAmountFromThePhoto() throws {
        let json = #"{"id":"c1","code":"SNAP-AAAAAA","hospitalName":"Synthetic Test Hospital","household":"1","income":"","homeState":null,"insurance":null,"programs":[],"balance":"466","errorKey":null,"error":null}"#
        let q = try JSONDecoder().decode(QuestionsScreen.self, from: Data(json.utf8))
        XCTAssertEqual(QuestionsView.form(from: q).balance, "466")
    }
}
