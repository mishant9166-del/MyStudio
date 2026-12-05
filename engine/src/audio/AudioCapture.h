#pragma once
#include <string>
#include <functional>
#include <vector>
#include <atomic>
#include <thread>
#ifdef _WIN32
#include <windows.h>
#include <mmdeviceapi.h>
#include <Audioclient.h>
#endif

namespace vs_engine {
namespace audio {

class AudioCapture {
public:
    using AudioCallback = std::function<void(const float* data, size_t numFrames, int channels, int sampleRate)>;

    AudioCapture();
    ~AudioCapture();

    bool start(const std::string& deviceId, bool isLoopback, AudioCallback callback);
    void stop();

private:
    void captureThread();

    std::atomic<bool> isRunning;
    std::thread m_thread;
    std::string deviceId;
    bool isLoopback;
    AudioCallback m_callback;

#ifdef _WIN32
    IMMDevice* pDevice;
    IAudioClient* pAudioClient;
    IAudioCaptureClient* pCaptureClient;
    WAVEFORMATEX* pFormat;
#else
    struct Impl;
    Impl* impl = nullptr;
#endif
};

} // namespace audio
} // namespace vs_engine
