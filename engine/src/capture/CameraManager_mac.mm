#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#include "CameraManager.h"
#include <iostream>
#include <vector>

namespace vs_engine {
namespace capture {

struct CameraManager::Impl {
    AVCaptureSession* session = nil;
    id delegate = nil;
    dispatch_queue_t queue = nil;
    std::vector<uint8_t> packedBuffer;
};

} // namespace capture
} // namespace vs_engine

@interface VSCameraDelegate : NSObject <AVCaptureVideoDataOutputSampleBufferDelegate>
@property (nonatomic, assign) std::function<void(const uint8_t*, size_t, int, int)>* callbackPtr;
@property (nonatomic, assign) std::atomic<bool>* capturingFlag;
@property (nonatomic, assign) std::vector<uint8_t>* packedBuffer;
@end

@implementation VSCameraDelegate
- (void)captureOutput:(AVCaptureOutput*)output
didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
       fromConnection:(AVCaptureConnection*)connection {
    (void)output;
    (void)connection;
    if (!self.capturingFlag || !self.capturingFlag->load()) return;
    if (!self.callbackPtr || !(*self.callbackPtr)) return;

    CVImageBufferRef imageBuffer = CMSampleBufferGetImageBuffer(sampleBuffer);
    if (!imageBuffer) return;

    CVPixelBufferLockBaseAddress(imageBuffer, kCVPixelBufferLock_ReadOnly);
    size_t width = CVPixelBufferGetWidth(imageBuffer);
    size_t height = CVPixelBufferGetHeight(imageBuffer);
    size_t bytesPerRow = CVPixelBufferGetBytesPerRow(imageBuffer);
    const uint8_t* baseAddr = static_cast<const uint8_t*>(CVPixelBufferGetBaseAddress(imageBuffer));

    if (baseAddr && width > 0 && height > 0) {
        size_t rowBytes = width * 4;
        size_t totalBytes = rowBytes * height;
        if (bytesPerRow == rowBytes) {
            (*self.callbackPtr)(baseAddr, totalBytes, static_cast<int>(width), static_cast<int>(height));
        } else if (self.packedBuffer) {
            self.packedBuffer->resize(totalBytes);
            for (size_t y = 0; y < height; y++) {
                memcpy(self.packedBuffer->data() + y * rowBytes, baseAddr + y * bytesPerRow, rowBytes);
            }
            (*self.callbackPtr)(self.packedBuffer->data(), totalBytes, static_cast<int>(width), static_cast<int>(height));
        }
    }

    CVPixelBufferUnlockBaseAddress(imageBuffer, kCVPixelBufferLock_ReadOnly);
}
@end

namespace vs_engine {
namespace capture {

static NSArray<AVCaptureDevice*>* discoverVideoDevices() {
    NSMutableArray<AVCaptureDeviceType>* types = [NSMutableArray arrayWithObject:AVCaptureDeviceTypeBuiltInWideAngleCamera];
    if (@available(macOS 14.0, *)) {
        [types addObject:AVCaptureDeviceTypeExternal];
    }
    if (@available(macOS 13.0, *)) {
        [types addObject:AVCaptureDeviceTypeDeskViewCamera];
    }
    AVCaptureDeviceDiscoverySession* session = [AVCaptureDeviceDiscoverySession
        discoverySessionWithDeviceTypes:types
                              mediaType:AVMediaTypeVideo
                               position:AVCaptureDevicePositionUnspecified];
    return session.devices ?: @[];
}

CameraManager::CameraManager() {
    impl = new Impl();
}

CameraManager::~CameraManager() {
    stopCapture();
    delete impl;
    impl = nullptr;
}

std::vector<CameraDevice> CameraManager::getDevices() {
    std::vector<CameraDevice> devices;
    @autoreleasepool {
        NSArray<AVCaptureDevice*>* avDevices = discoverVideoDevices();
        for (AVCaptureDevice* dev in avDevices) {
            std::string uid = dev.uniqueID ? std::string([dev.uniqueID UTF8String]) : "";
            std::string name = dev.localizedName ? std::string([dev.localizedName UTF8String]) : "Camera";
            devices.push_back({ uid, name });
        }
    }
    return devices;
}

bool CameraManager::startCapture(const std::string& deviceId, std::function<void(const uint8_t*, size_t, int, int)> frameCallback) {
    std::lock_guard<std::mutex> lock(captureMutex);
    if (isCapturing) return false;

    AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
    if (status == AVAuthorizationStatusNotDetermined) {
        dispatch_semaphore_t authSem = dispatch_semaphore_create(0);
        __block BOOL granted = NO;
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL g) {
            granted = g;
            dispatch_semaphore_signal(authSem);
        }];
        dispatch_semaphore_wait(authSem, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC));
        if (!granted) {
            std::cerr << "Camera permission denied by user." << std::endl;
            return false;
        }
    } else if (status == AVAuthorizationStatusDenied || status == AVAuthorizationStatusRestricted) {
        std::cerr << "Camera permission denied or restricted in macOS System Settings." << std::endl;
        return false;
    }

    @autoreleasepool {
        NSArray<AVCaptureDevice*>* avDevices = discoverVideoDevices();
        if (avDevices.count == 0) return false;

        AVCaptureDevice* targetDevice = nil;
        if (!deviceId.empty()) {
            NSString* targetUid = [NSString stringWithUTF8String:deviceId.c_str()];
            for (AVCaptureDevice* dev in avDevices) {
                if ([dev.uniqueID isEqualToString:targetUid]) {
                    targetDevice = dev;
                    break;
                }
            }
        }
        if (!targetDevice) {
            targetDevice = avDevices.firstObject;
        }

        NSError* err = nil;
        AVCaptureDeviceInput* input = [AVCaptureDeviceInput deviceInputWithDevice:targetDevice error:&err];
        if (!input || err) {
            std::cerr << "Failed to create AVCaptureDeviceInput: "
                      << (err ? [err.localizedDescription UTF8String] : "unknown error") << std::endl;
            return false;
        }

        AVCaptureSession* session = [[AVCaptureSession alloc] init];
        if ([session canSetSessionPreset:AVCaptureSessionPreset1280x720]) {
            session.sessionPreset = AVCaptureSessionPreset1280x720;
        }

        if (![session canAddInput:input]) {
            return false;
        }
        [session addInput:input];

        AVCaptureVideoDataOutput* output = [[AVCaptureVideoDataOutput alloc] init];
        output.alwaysDiscardsLateVideoFrames = YES;
        output.videoSettings = @{
            (id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA)
        };

        if (![session canAddOutput:output]) {
            return false;
        }
        [session addOutput:output];

        this->onFrame = frameCallback;
        VSCameraDelegate* delegate = [[VSCameraDelegate alloc] init];
        delegate.callbackPtr = &this->onFrame;
        delegate.capturingFlag = &this->isCapturing;
        delegate.packedBuffer = &impl->packedBuffer;

        dispatch_queue_t queue = dispatch_queue_create("com.videostudio.camera", DISPATCH_QUEUE_SERIAL);
        [output setSampleBufferDelegate:delegate queue:queue];

        impl->session = session;
        impl->delegate = delegate;
        impl->queue = queue;

        isCapturing = true;
        [session startRunning];
        return true;
    }
}

void CameraManager::stopCapture() {
    std::lock_guard<std::mutex> lock(captureMutex);
    isCapturing = false;
    if (impl && impl->session) {
        [impl->session stopRunning];
        impl->session = nil;
        impl->delegate = nil;
        impl->queue = nil;
    }
}

void CameraManager::captureLoop() {
    // Handled via AVCaptureVideoDataOutputSampleBufferDelegate dispatch queue on macOS
}

} // namespace capture
} // namespace vs_engine
