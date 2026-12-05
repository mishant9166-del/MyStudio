#pragma once
#ifdef _WIN32
#include <windows.h>
#endif
#include <vector>
#include <string>

namespace vs_engine {

class VirtualCameraEngine {
public:
    static VirtualCameraEngine& getInstance() {
        static VirtualCameraEngine instance;
        return instance;
    }

    bool start();
    void stop();
    bool isRunning() const { return m_running; }

    // Push 1080p BGRA frame
    void pushFrame(const unsigned char* buffer, size_t length);

private:
    VirtualCameraEngine();
    ~VirtualCameraEngine();

    bool m_running;
#ifdef _WIN32
    HANDLE m_hMapFile;
    unsigned char* m_pBuf;
    HANDLE m_hEvent;
#endif
};

} // namespace vs_engine
