#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#include "RecordingEngine.h"
#include <iostream>

namespace vs_engine {
namespace recording {

struct RecordingEngine::Impl {
    AVAssetWriter* writer = nil;
    AVAssetWriterInput* videoInput = nil;
    AVAssetWriterInputPixelBufferAdaptor* adaptor = nil;
    AVAssetWriterInput* audioInput = nil;
    bool sessionStarted = false;
};

RecordingEngine::RecordingEngine() {
    m_impl = new Impl();
}

RecordingEngine::~RecordingEngine() {
    stopRecording();
    delete m_impl;
    m_impl = nullptr;
}

bool RecordingEngine::startRecording(const std::string& path, const RecordingSettings& settings) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_isRecording) return false;

    m_settings = settings;
    m_firstVideoTimestamp = -1;
    m_firstAudioTimestamp = -1;

    @autoreleasepool {
        NSString* nsPath = [NSString stringWithUTF8String:path.c_str()];
        NSURL* url = [NSURL fileURLWithPath:nsPath];
        [[NSFileManager defaultManager] removeItemAtURL:url error:nil];

        AVFileType fileType = AVFileTypeMPEG4;
        if ([[nsPath.pathExtension lowercaseString] isEqualToString:@"mov"]) {
            fileType = AVFileTypeQuickTimeMovie;
        }

        NSError* err = nil;
        AVAssetWriter* writer = [AVAssetWriter assetWriterWithURL:url fileType:fileType error:&err];
        if (!writer || err) {
            std::cerr << "Failed to create AVAssetWriter: "
                      << (err ? [err.localizedDescription UTF8String] : "unknown") << std::endl;
            return false;
        }

        NSDictionary* videoSettings = @{
            AVVideoCodecKey: AVVideoCodecTypeH264,
            AVVideoWidthKey: @(settings.videoWidth),
            AVVideoHeightKey: @(settings.videoHeight),
            AVVideoCompressionPropertiesKey: @{
                AVVideoAverageBitRateKey: @(settings.videoBitrate),
                AVVideoExpectedSourceFrameRateKey: @(settings.videoFps)
            }
        };

        AVAssetWriterInput* videoInput = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:videoSettings];
        videoInput.expectsMediaDataInRealTime = YES;

        NSDictionary* pixelAttrs = @{
            (id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA),
            (id)kCVPixelBufferWidthKey: @(settings.videoWidth),
            (id)kCVPixelBufferHeightKey: @(settings.videoHeight)
        };
        AVAssetWriterInputPixelBufferAdaptor* adaptor = [AVAssetWriterInputPixelBufferAdaptor
            assetWriterInputPixelBufferAdaptorWithAssetWriterInput:videoInput
                                       sourcePixelBufferAttributes:pixelAttrs];

        if ([writer canAddInput:videoInput]) {
            [writer addInput:videoInput];
        } else {
            return false;
        }

        AudioChannelLayout acl = {};
        acl.mChannelLayoutTag = kAudioChannelLayoutTag_Stereo;
        NSDictionary* audioSettings = @{
            AVFormatIDKey: @(kAudioFormatMPEG4AAC),
            AVSampleRateKey: @(settings.audioSampleRate),
            AVNumberOfChannelsKey: @(settings.audioChannels),
            AVEncoderBitRateKey: @(settings.audioBitrate),
            AVChannelLayoutKey: [NSData dataWithBytes:&acl length:sizeof(acl)]
        };

        AVAssetWriterInput* audioInput = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeAudio outputSettings:audioSettings];
        audioInput.expectsMediaDataInRealTime = YES;
        if ([writer canAddInput:audioInput]) {
            [writer addInput:audioInput];
        }

        if (![writer startWriting]) {
            return false;
        }

        m_impl->writer = writer;
        m_impl->videoInput = videoInput;
        m_impl->adaptor = adaptor;
        m_impl->audioInput = audioInput;
        m_impl->sessionStarted = false;
        m_isRecording = true;
        return true;
    }
}

void RecordingEngine::stopRecording() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_isRecording) return;
    m_isRecording = false;

    @autoreleasepool {
        if (m_impl && m_impl->writer) {
            [m_impl->videoInput markAsFinished];
            [m_impl->audioInput markAsFinished];
            dispatch_semaphore_t sem = dispatch_semaphore_create(0);
            [m_impl->writer finishWritingWithCompletionHandler:^{
                dispatch_semaphore_signal(sem);
            }];
            dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC));
            m_impl->writer = nil;
            m_impl->videoInput = nil;
            m_impl->adaptor = nil;
            m_impl->audioInput = nil;
            m_impl->sessionStarted = false;
        }
    }
}

void RecordingEngine::pushVideoFrame(const uint8_t* buffer, LONGLONG timestamp) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_isRecording || !m_impl || !m_impl->writer || !m_impl->videoInput || !m_impl->adaptor) return;

    if (m_firstVideoTimestamp < 0) m_firstVideoTimestamp = timestamp;
    CMTime pts = CMTimeMake(timestamp - m_firstVideoTimestamp, 10000000);

    @autoreleasepool {
        if (!m_impl->sessionStarted) {
            [m_impl->writer startSessionAtSourceTime:pts];
            m_impl->sessionStarted = true;
        }
        if (!m_impl->videoInput.readyForMoreMediaData) return;

        CVPixelBufferRef pixelBuffer = nullptr;
        CVReturn status = CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, m_impl->adaptor.pixelBufferPool, &pixelBuffer);
        if (status != kCVReturnSuccess || !pixelBuffer) return;

        CVPixelBufferLockBaseAddress(pixelBuffer, 0);
        uint8_t* dest = static_cast<uint8_t*>(CVPixelBufferGetBaseAddress(pixelBuffer));
        size_t destBytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer);
        size_t srcBytesPerRow = static_cast<size_t>(m_settings.videoWidth) * 4;
        for (int y = 0; y < m_settings.videoHeight; y++) {
            memcpy(dest + y * destBytesPerRow, buffer + y * srcBytesPerRow, srcBytesPerRow);
        }
        CVPixelBufferUnlockBaseAddress(pixelBuffer, 0);

        [m_impl->adaptor appendPixelBuffer:pixelBuffer withPresentationTime:pts];
        CVPixelBufferRelease(pixelBuffer);
    }
}

void RecordingEngine::pushAudioBuffer(const float* buffer, size_t frames, LONGLONG timestamp) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_isRecording || !m_impl || !m_impl->writer || !m_impl->audioInput || !m_impl->sessionStarted) return;
    if (!m_impl->audioInput.readyForMoreMediaData || frames == 0) return;

    if (m_firstAudioTimestamp < 0) m_firstAudioTimestamp = timestamp;
    CMTime pts = CMTimeMake(timestamp - m_firstAudioTimestamp, 10000000);

    @autoreleasepool {
        AudioStreamBasicDescription asbd = {};
        asbd.mSampleRate = m_settings.audioSampleRate;
        asbd.mFormatID = kAudioFormatLinearPCM;
        asbd.mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked;
        asbd.mBytesPerPacket = sizeof(float) * m_settings.audioChannels;
        asbd.mFramesPerPacket = 1;
        asbd.mBytesPerFrame = sizeof(float) * m_settings.audioChannels;
        asbd.mChannelsPerFrame = m_settings.audioChannels;
        asbd.mBitsPerChannel = 32;

        CMAudioFormatDescriptionRef format = nullptr;
        if (CMAudioFormatDescriptionCreate(kCFAllocatorDefault, &asbd, 0, nullptr, 0, nullptr, nullptr, &format) != noErr || !format) {
            return;
        }

        size_t dataSize = frames * m_settings.audioChannels * sizeof(float);
        CMBlockBufferRef blockBuf = nullptr;
        if (CMBlockBufferCreateWithMemoryBlock(kCFAllocatorDefault, nullptr, dataSize, kCFAllocatorDefault, nullptr, 0, dataSize, 0, &blockBuf) != noErr || !blockBuf) {
            CFRelease(format);
            return;
        }
        CMBlockBufferReplaceDataBytes(buffer, blockBuf, 0, dataSize);

        CMSampleBufferRef sampleBuf = nullptr;
        if (CMAudioSampleBufferCreateReadyWithPacketDescriptions(kCFAllocatorDefault, blockBuf, format, frames, pts, nullptr, &sampleBuf) == noErr && sampleBuf) {
            [m_impl->audioInput appendSampleBuffer:sampleBuf];
            CFRelease(sampleBuf);
        }
        CFRelease(blockBuf);
        CFRelease(format);
    }
}

} // namespace recording
} // namespace vs_engine
