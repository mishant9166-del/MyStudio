#import <AudioToolbox/AudioToolbox.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreAudio/CoreAudio.h>
#include "AudioCapture.h"
#include <iostream>

namespace vs_engine {
namespace audio {

struct AudioCapture::Impl {
    AudioQueueRef queue = nullptr;
    AudioQueueBufferRef buffers[3] = { nullptr, nullptr, nullptr };
    AudioCapture::AudioCallback callback;
    std::atomic<bool>* runningFlag = nullptr;

    static void inputCallback(
        void* inUserData,
        AudioQueueRef inAQ,
        AudioQueueBufferRef inBuffer,
        const AudioTimeStamp* inStartTime,
        UInt32 inNumberPacketDescriptions,
        const AudioStreamPacketDescription* inPacketDescs) {
        (void)inStartTime;
        (void)inNumberPacketDescriptions;
        (void)inPacketDescs;

        auto* impl = static_cast<Impl*>(inUserData);
        if (!impl || !impl->runningFlag || !impl->runningFlag->load()) return;

        if (inBuffer->mAudioDataByteSize > 0 && impl->callback) {
            const float* samples = static_cast<const float*>(inBuffer->mAudioData);
            size_t numFrames = inBuffer->mAudioDataByteSize / (sizeof(float) * 2);
            if (numFrames > 0) {
                impl->callback(samples, numFrames, 2, 48000);
            }
        }

        if (impl->runningFlag->load()) {
            AudioQueueEnqueueBuffer(inAQ, inBuffer, 0, nullptr);
        }
    }
};

AudioCapture::AudioCapture() : isRunning(false), isLoopback(false) {
    impl = new Impl();
}

AudioCapture::~AudioCapture() {
    stop();
    delete impl;
    impl = nullptr;
}

bool AudioCapture::start(const std::string& deviceId, bool isLoopback, AudioCallback callback) {
    if (isRunning) return false;

    this->deviceId = deviceId;
    this->isLoopback = isLoopback;
    this->m_callback = callback;

    if (isLoopback) {
        // Desktop loopback audio requires ScreenCaptureKit audio or a virtual audio device (e.g. BlackHole) on macOS
        std::cerr << "Desktop loopback capture is only supported via virtual audio input on macOS currently." << std::endl;
        return false;
    }

    AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
    if (status == AVAuthorizationStatusNotDetermined) {
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        __block BOOL granted = NO;
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL g) {
            granted = g;
            dispatch_semaphore_signal(sem);
        }];
        dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC));
        if (!granted) return false;
    } else if (status == AVAuthorizationStatusDenied || status == AVAuthorizationStatusRestricted) {
        return false;
    }

    AudioStreamBasicDescription fmt = {};
    fmt.mSampleRate = 48000.0;
    fmt.mFormatID = kAudioFormatLinearPCM;
    fmt.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked;
    fmt.mBytesPerPacket = sizeof(float) * 2;
    fmt.mFramesPerPacket = 1;
    fmt.mBytesPerFrame = sizeof(float) * 2;
    fmt.mChannelsPerFrame = 2;
    fmt.mBitsPerChannel = 32;

    impl->callback = callback;
    impl->runningFlag = &isRunning;

    OSStatus err = AudioQueueNewInput(&fmt, Impl::inputCallback, impl, nullptr, kCFRunLoopCommonModes, 0, &impl->queue);
    if (err != noErr || !impl->queue) {
        std::cerr << "AudioQueueNewInput failed: " << err << std::endl;
        return false;
    }

    if (!deviceId.empty() && deviceId != "default") {
        CFStringRef uidRef = CFStringCreateWithCString(kCFAllocatorDefault, deviceId.c_str(), kCFStringEncodingUTF8);
        if (uidRef) {
            AudioQueueSetProperty(impl->queue, kAudioQueueProperty_CurrentDevice, &uidRef, sizeof(uidRef));
            CFRelease(uidRef);
        }
    }

    const UInt32 bufferSize = 960 * sizeof(float) * 2; // 20ms @ 48kHz stereo
    for (int i = 0; i < 3; i++) {
        AudioQueueAllocateBuffer(impl->queue, bufferSize, &impl->buffers[i]);
        AudioQueueEnqueueBuffer(impl->queue, impl->buffers[i], 0, nullptr);
    }

    isRunning = true;
    err = AudioQueueStart(impl->queue, nullptr);
    if (err != noErr) {
        isRunning = false;
        AudioQueueDispose(impl->queue, true);
        impl->queue = nullptr;
        return false;
    }

    return true;
}

void AudioCapture::stop() {
    isRunning = false;
    if (impl && impl->queue) {
        AudioQueueStop(impl->queue, true);
        AudioQueueDispose(impl->queue, true);
        impl->queue = nullptr;
        for (int i = 0; i < 3; i++) {
            impl->buffers[i] = nullptr;
        }
    }
}

void AudioCapture::captureThread() {
    // Handled via AudioQueue callback on macOS
}

} // namespace audio
} // namespace vs_engine
