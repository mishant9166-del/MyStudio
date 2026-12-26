#pragma once
#ifdef _WIN32
#include <windows.h>
#endif
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

namespace vs_engine {

struct VCamShmHeader {
    uint32_t magic;    // 'MSVC' = 0x4D535643
    uint32_t width;
    uint32_t height;
    uint32_t sequence;
};

class VirtualCameraEngine {
public:
    static VirtualCameraEngine& getInstance() {
        static VirtualCameraEngine instance;
        return instance;
    }

    bool start();
    void stop();
    bool isRunning() const { return m_running; }

    void setCameraName(const std::string& name);
    std::string getCameraName() const;

    // Push 1080p BGRA frame (legacy helper)
    void pushFrame(const unsigned char* buffer, size_t length);

    // Push RGBA frame of arbitrary dimensions (scaled/converted to BGRA)
    void pushFrameRGBA(const unsigned char* rgba, int width, int height);

private:
    VirtualCameraEngine();
    ~VirtualCameraEngine();

    bool m_running;
    std::string m_cameraName;
    mutable std::mutex m_mutex;
    uint32_t m_sequence;

#ifdef _WIN32
    HANDLE m_hMapFile;
    unsigned char* m_pBuf;
    HANDLE m_hEvent;
#elif defined(__APPLE__)
    int m_shmFd;
    unsigned char* m_pShmBuf;
    size_t m_shmSize;
#endif
};

} // namespace vs_engine
