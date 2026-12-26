import Foundation
import CoreMediaIO
import CoreVideo
import CoreMedia
import os.log

private let vcamLog = Logger(subsystem: "com.mystudio.desktop.camera-extension", category: "CMIO")
private let vcamShmPath = "/tmp/mystudio_vcam.shm"
private let vcamNamePath = "/tmp/mystudio_vcam_name.txt"
private let vcamMagic: UInt32 = 0x4D535643 // 'MSVC'

private func readConfiguredCameraName() -> String {
    if let raw = try? String(contentsOfFile: vcamNamePath, encoding: .utf8) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            return trimmed
        }
    }
    return "MyStudio Virtual Webcam"
}

final class MyStudioStreamSource: NSObject, CMIOExtensionStreamSource {
    private(set) var stream: CMIOExtensionStream!
    private let device: CMIOExtensionDevice
    private let _streamFormat: CMIOExtensionStreamFormat
    private let queue = DispatchQueue(label: "com.mystudio.camera.stream", qos: .userInteractive)
    private var timer: DispatchSourceTimer?
    private var streamingClients = 0
    private var lastSequence: UInt32 = 0
    private var shmPtr: UnsafeMutableRawPointer?
    private var shmLength: Int = 0
    private var shmFd: Int32 = -1
    private let width = 1920
    private let height = 1080
    private let fps = 30

    init(localizedName: String, streamID: UUID, streamFormat: CMIOExtensionStreamFormat, device: CMIOExtensionDevice) {
        self.device = device
        self._streamFormat = streamFormat
        super.init()
        self.stream = CMIOExtensionStream(
            localizedName: localizedName,
            streamID: streamID,
            direction: .source,
            clockType: .hostTime,
            source: self
        )
    }

    var formats: [CMIOExtensionStreamFormat] {
        [_streamFormat]
    }

    var availableProperties: Set<CMIOExtensionProperty> {
        [.streamActiveFormatIndex, .streamFrameDuration]
    }

    func streamProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionStreamProperties {
        let props = CMIOExtensionStreamProperties(dictionary: [:])
        if properties.contains(.streamActiveFormatIndex) {
            props.activeFormatIndex = 0
        }
        if properties.contains(.streamFrameDuration) {
            props.frameDuration = CMTime(value: 1, timescale: Int32(fps))
        }
        return props
    }

    func setStreamProperties(_ streamProperties: CMIOExtensionStreamProperties) throws {
        // Fixed 1080p30 format
    }

    func authorizedToStartStream(for client: CMIOExtensionClient) -> Bool {
        true
    }

    func startStream() throws {
        queue.async { [weak self] in
            guard let self else { return }
            self.streamingClients += 1
            if self.streamingClients == 1 {
                self.startPumpingFrames()
            }
        }
    }

    func stopStream() throws {
        queue.async { [weak self] in
            guard let self else { return }
            self.streamingClients = max(0, self.streamingClients - 1)
            if self.streamingClients == 0 {
                self.stopPumpingFrames()
            }
        }
    }

    private func openSharedMemoryIfNeeded() -> UnsafeMutableRawPointer? {
        if let ptr = shmPtr { return ptr }
        let fd = open(vcamShmPath, O_RDONLY)
        guard fd >= 0 else { return nil }
        var st = stat()
        guard fstat(fd, &st) == 0, st.st_size >= 16 + width * height * 4 else {
            close(fd)
            return nil
        }
        let mapped = mmap(nil, Int(st.st_size), PROT_READ, MAP_SHARED, fd, 0)
        guard mapped != MAP_FAILED, let valid = mapped else {
            close(fd)
            return nil
        }
        shmFd = fd
        shmPtr = valid
        shmLength = Int(st.st_size)
        return valid
    }

    private func closeSharedMemory() {
        if let ptr = shmPtr, shmLength > 0 {
            munmap(ptr, shmLength)
        }
        if shmFd >= 0 {
            close(shmFd)
        }
        shmPtr = nil
        shmLength = 0
        shmFd = -1
    }

    private func startPumpingFrames() {
        guard timer == nil else { return }
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now(), repeating: .milliseconds(1000 / fps), leeway: .milliseconds(2))
        t.setEventHandler { [weak self] in
            self?.emitFrame()
        }
        t.resume()
        timer = t
        vcamLog.info("MyStudio CMIO stream started")
    }

    private func stopPumpingFrames() {
        timer?.cancel()
        timer = nil
        closeSharedMemory()
        vcamLog.info("MyStudio CMIO stream stopped")
    }

    private func emitFrame() {
        var pixelBuffer: CVPixelBuffer?
        let attrs: [String: Any] = [
            kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]
        ]
        let status = CVPixelBufferCreate(
            kCFAllocatorDefault,
            width,
            height,
            kCVPixelFormatType_32BGRA,
            attrs as CFDictionary,
            &pixelBuffer
        )
        guard status == kCVReturnSuccess, let pb = pixelBuffer else { return }

        CVPixelBufferLockBaseAddress(pb, [])
        defer { CVPixelBufferUnlockBaseAddress(pb, []) }

        if let dstBase = CVPixelBufferGetBaseAddress(pb) {
            let dstBytesPerRow = CVPixelBufferGetBytesPerRow(pb)
            var wroteFrame = false

            if let shm = openSharedMemoryIfNeeded() {
                let hdr = shm.assumingMemoryBound(to: UInt32.self)
                let magic = hdr[0]
                let srcW = Int(hdr[1])
                let srcH = Int(hdr[2])
                let seq = hdr[3]
                if magic == vcamMagic, srcW > 0, srcH > 0, seq > 0 {
                    let srcPixels = shm.advanced(by: 16)
                    let copyW = min(srcW, width)
                    let copyH = min(srcH, height)
                    let srcStride = srcW * 4
                    for y in 0..<copyH {
                        memcpy(
                            dstBase.advanced(by: y * dstBytesPerRow),
                            srcPixels.advanced(by: y * srcStride),
                            copyW * 4
                        )
                    }
                    lastSequence = seq
                    wroteFrame = true
                }
            }

            if !wroteFrame {
                memset(dstBase, 0x12, dstBytesPerRow * height)
            }
        }

        var formatDesc: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(
            allocator: kCFAllocatorDefault,
            imageBuffer: pb,
            formatDescriptionOut: &formatDesc
        )
        guard let desc = formatDesc else { return }

        let now = CMClockGetTime(CMClockGetHostTimeClock())
        var timing = CMSampleTimingInfo(
            duration: CMTime(value: 1, timescale: Int32(fps)),
            presentationTimeStamp: now,
            decodeTimeStamp: .invalid
        )
        var sampleBuffer: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(
            allocator: kCFAllocatorDefault,
            imageBuffer: pb,
            formatDescription: desc,
            sampleTiming: &timing,
            sampleBufferOut: &sampleBuffer
        )
        if let sb = sampleBuffer {
            stream.send(
                sb,
                discontinuity: [],
                hostTimeInNanoseconds: UInt64(CMTimeGetSeconds(now) * 1_000_000_000)
            )
        }
    }
}

final class MyStudioDeviceSource: NSObject, CMIOExtensionDeviceSource {
    private(set) var device: CMIOExtensionDevice!
    private var streamSource: MyStudioStreamSource!

    init(localizedName: String) {
        super.init()
        let deviceID = UUID(uuidString: "E520D841-3F71-4198-8422-CDB66952F398")!
        self.device = CMIOExtensionDevice(
            localizedName: localizedName,
            deviceID: deviceID,
            legacyDeviceID: nil,
            source: self
        )

        let dims = CMVideoDimensions(width: 1920, height: 1080)
        var formatDescription: CMFormatDescription?
        CMVideoFormatDescriptionCreate(
            allocator: kCFAllocatorDefault,
            codecType: kCVPixelFormatType_32BGRA,
            width: dims.width,
            height: dims.height,
            extensions: nil,
            formatDescriptionOut: &formatDescription
        )
        let streamFormat = CMIOExtensionStreamFormat(
            formatDescription: formatDescription!,
            maxFrameDuration: CMTime(value: 1, timescale: 30),
            minFrameDuration: CMTime(value: 1, timescale: 30),
            validFrameDurations: nil
        )
        let streamID = UUID(uuidString: "A7B9C102-1122-4455-8899-AABBCCDDEEFF")!
        self.streamSource = MyStudioStreamSource(
            localizedName: "\(localizedName) Stream",
            streamID: streamID,
            streamFormat: streamFormat,
            device: self.device
        )
        try? self.device.addStream(self.streamSource.stream)
    }

    var availableProperties: Set<CMIOExtensionProperty> {
        [.deviceTransportType, .deviceModel]
    }

    func deviceProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionDeviceProperties {
        let props = CMIOExtensionDeviceProperties(dictionary: [:])
        if properties.contains(.deviceTransportType) {
            props.transportType = 0x76697274 // 'virt' (kIOAudioDeviceTransportTypeVirtual)
        }
        if properties.contains(.deviceModel) {
            props.model = readConfiguredCameraName()
        }
        return props
    }

    func setDeviceProperties(_ deviceProperties: CMIOExtensionDeviceProperties) throws {}
}

final class MyStudioProviderSource: NSObject, CMIOExtensionProviderSource {
    private(set) var provider: CMIOExtensionProvider!
    private var deviceSource: MyStudioDeviceSource!

    init(clientQueue: DispatchQueue?) {
        super.init()
        self.provider = CMIOExtensionProvider(source: self, clientQueue: clientQueue)
        self.deviceSource = MyStudioDeviceSource(localizedName: readConfiguredCameraName())
        try? self.provider.addDevice(self.deviceSource.device)
    }

    func connect(to client: CMIOExtensionClient) throws {}
    func disconnect(from client: CMIOExtensionClient) {}

    var availableProperties: Set<CMIOExtensionProperty> {
        [.providerManufacturer]
    }

    func providerProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionProviderProperties {
        let props = CMIOExtensionProviderProperties(dictionary: [:])
        if properties.contains(.providerManufacturer) {
            props.manufacturer = "MyStudio"
        }
        return props
    }

    func setProviderProperties(_ providerProperties: CMIOExtensionProviderProperties) throws {}
}
