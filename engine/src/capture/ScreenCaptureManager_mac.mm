#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include "ScreenCaptureManager.h"
#include <iostream>
#include <vector>

namespace vs_engine {
namespace capture {

struct ScreenCaptureManager::Impl {
    SCStream* stream = nil;
    id delegate = nil;
    dispatch_queue_t queue = nil;
    std::vector<uint8_t> packedBuffer;
};

} // namespace capture
} // namespace vs_engine

@interface VSScreenDelegate : NSObject <SCStreamOutput, SCStreamDelegate>
@property (nonatomic, assign) std::function<void(const uint8_t*, size_t, int, int)>* callbackPtr;
@property (nonatomic, assign) std::atomic<bool>* capturingFlag;
@property (nonatomic, assign) std::vector<uint8_t>* packedBuffer;
@end

@implementation VSScreenDelegate
- (void)stream:(SCStream*)stream didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer ofType:(SCStreamOutputType)type {
    (void)stream;
    if (type != SCStreamOutputTypeScreen) return;
    if (!self.capturingFlag || !self.capturingFlag->load()) return;
    if (!self.callbackPtr || !(*self.callbackPtr)) return;
    if (!CMSampleBufferIsValid(sampleBuffer)) return;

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

- (void)stream:(SCStream*)stream didStopWithError:(NSError*)error {
    (void)stream;
    if (error) {
        std::cerr << "SCStream stopped with error: " << [error.localizedDescription UTF8String] << std::endl;
    }
    if (self.capturingFlag) {
        self.capturingFlag->store(false);
    }
}
@end

namespace vs_engine {
namespace capture {

ScreenCaptureManager::ScreenCaptureManager() {
    impl = new Impl();
}

ScreenCaptureManager::~ScreenCaptureManager() {
    stopCapture();
    delete impl;
    impl = nullptr;
}

std::vector<DisplayDevice> ScreenCaptureManager::getDisplays() {
    std::vector<DisplayDevice> displays;
    uint32_t displayCount = 0;
    if (CGGetActiveDisplayList(0, nullptr, &displayCount) != kCGErrorSuccess || displayCount == 0) {
        return displays;
    }

    std::vector<CGDirectDisplayID> ids(displayCount);
    if (CGGetActiveDisplayList(displayCount, ids.data(), &displayCount) != kCGErrorSuccess) {
        return displays;
    }

    for (uint32_t i = 0; i < displayCount; i++) {
        CGDirectDisplayID did = ids[i];
        CGRect bounds = CGDisplayBounds(did);
        int width = static_cast<int>(bounds.size.width);
        int height = static_cast<int>(bounds.size.height);
        bool isMain = CGDisplayIsMain(did);
        displays.push_back({
            std::to_string(did),
            "Display " + std::to_string(i + 1) + " (" + std::to_string(width) + "x" + std::to_string(height) + ")",
            width,
            height,
            isMain
        });
    }
    return displays;
}

bool ScreenCaptureManager::startCapture(const std::string& displayId, std::function<void(const uint8_t*, size_t, int, int)> frameCallback) {
    std::lock_guard<std::mutex> lock(captureMutex);
    if (isCapturing) return false;

    if (!CGPreflightScreenCaptureAccess()) {
        CGRequestScreenCaptureAccess();
        if (!CGPreflightScreenCaptureAccess()) {
            std::cerr << "Screen Recording permission not granted on macOS." << std::endl;
            return false;
        }
    }

    @autoreleasepool {
        CGDirectDisplayID targetId = CGMainDisplayID();
        if (!displayId.empty()) {
            try {
                targetId = static_cast<CGDirectDisplayID>(std::stoul(displayId));
            } catch (...) {}
        }

        __block SCDisplay* matchedDisplay = nil;
        __block NSError* shareError = nil;
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);

        [SCShareableContent getShareableContentWithCompletionHandler:^(SCShareableContent* content, NSError* error) {
            if (error) {
                shareError = error;
            } else if (content) {
                for (SCDisplay* disp in content.displays) {
                    if (disp.displayID == targetId) {
                        matchedDisplay = disp;
                        break;
                    }
                }
                if (!matchedDisplay && content.displays.count > 0) {
                    matchedDisplay = content.displays.firstObject;
                }
            }
            dispatch_semaphore_signal(sem);
        }];

        dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC));
        if (shareError || !matchedDisplay) {
            std::cerr << "Failed to get SCShareableContent: "
                      << (shareError ? [shareError.localizedDescription UTF8String] : "no display") << std::endl;
            return false;
        }

        currentWidth = static_cast<int>(matchedDisplay.width);
        currentHeight = static_cast<int>(matchedDisplay.height);

        SCContentFilter* filter = [[SCContentFilter alloc] initWithDisplay:matchedDisplay excludingWindows:@[]];
        SCStreamConfiguration* config = [[SCStreamConfiguration alloc] init];
        config.width = static_cast<size_t>(currentWidth);
        config.height = static_cast<size_t>(currentHeight);
        config.pixelFormat = kCVPixelFormatType_32BGRA;
        config.minimumFrameInterval = CMTimeMake(1, 30);
        config.showsCursor = YES;
        config.queueDepth = 4;

        this->onFrame = frameCallback;
        VSScreenDelegate* delegate = [[VSScreenDelegate alloc] init];
        delegate.callbackPtr = &this->onFrame;
        delegate.capturingFlag = &this->isCapturing;
        delegate.packedBuffer = &impl->packedBuffer;

        dispatch_queue_t queue = dispatch_queue_create("com.videostudio.screen", DISPATCH_QUEUE_SERIAL);
        SCStream* stream = [[SCStream alloc] initWithFilter:filter configuration:config delegate:delegate];

        NSError* addErr = nil;
        if (![stream addStreamOutput:delegate type:SCStreamOutputTypeScreen sampleHandlerQueue:queue error:&addErr]) {
            std::cerr << "Failed to add SCStream output: "
                      << (addErr ? [addErr.localizedDescription UTF8String] : "unknown") << std::endl;
            return false;
        }

        __block bool started = false;
        dispatch_semaphore_t startSem = dispatch_semaphore_create(0);
        [stream startCaptureWithCompletionHandler:^(NSError* error) {
            if (!error) {
                started = true;
            } else {
                std::cerr << "SCStream start failed: " << [error.localizedDescription UTF8String] << std::endl;
            }
            dispatch_semaphore_signal(startSem);
        }];

        dispatch_semaphore_wait(startSem, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC));
        if (!started) {
            return false;
        }

        impl->stream = stream;
        impl->delegate = delegate;
        impl->queue = queue;
        isCapturing = true;
        return true;
    }
}

void ScreenCaptureManager::stopCapture() {
    std::lock_guard<std::mutex> lock(captureMutex);
    isCapturing = false;
    if (impl && impl->stream) {
        dispatch_semaphore_t stopSem = dispatch_semaphore_create(0);
        [impl->stream stopCaptureWithCompletionHandler:^(NSError* error) {
            (void)error;
            dispatch_semaphore_signal(stopSem);
        }];
        dispatch_semaphore_wait(stopSem, dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC));
        impl->stream = nil;
        impl->delegate = nil;
        impl->queue = nil;
    }
}

} // namespace capture
} // namespace vs_engine
