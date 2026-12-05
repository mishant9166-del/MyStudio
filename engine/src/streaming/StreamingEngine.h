#pragma once
#include <string>
#ifdef _WIN32
#include <windows.h>
#else
#include <sys/types.h>
#endif
#include <thread>
#include <atomic>
#include <mutex>
#include <cstdint>

namespace vs_engine {
namespace streaming {

class StreamingEngine {
public:
    StreamingEngine();
    ~StreamingEngine();

    bool startStreaming(const std::string& ffmpegPath, const std::string& rtmpUrl, int videoBitrate, int audioBitrate, int fps);
    void stopStreaming();

    void pushVideoFrame(const uint8_t* buffer, size_t length);
    void pushAudioBuffer(const uint8_t* buffer, size_t length);

private:
    void videoConnectThread();
    void audioConnectThread();

#ifdef _WIN32
    HANDLE m_hVideoPipe = INVALID_HANDLE_VALUE;
    HANDLE m_hAudioPipe = INVALID_HANDLE_VALUE;
    HANDLE m_hProcess = nullptr;
    HANDLE m_hThread = nullptr;
#else
    int m_videoFd = -1;
    int m_audioFd = -1;
    std::string m_videoFifoPath;
    std::string m_audioFifoPath;
    pid_t m_ffmpegPid = -1;
#endif

    std::atomic<bool> m_isStreaming = false;
    std::atomic<bool> m_videoConnected = false;
    std::atomic<bool> m_audioConnected = false;

    std::thread m_videoThread;
    std::thread m_audioThread;
    
    std::mutex m_videoMutex;
    std::mutex m_audioMutex;
};

} // namespace streaming
} // namespace vs_engine
