#include "VirtualCameraEngine.h"
#include <algorithm>
#include <cstring>
#include <fstream>
#include <iostream>

#ifndef _WIN32
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace vs_engine {

static constexpr uint32_t VCAM_MAGIC = 0x4D535643; // 'MSVC'
static constexpr int VCAM_MAX_WIDTH = 1920;
static constexpr int VCAM_MAX_HEIGHT = 1080;
static constexpr size_t VCAM_MAX_PIXELS_BYTES = static_cast<size_t>(VCAM_MAX_WIDTH) * VCAM_MAX_HEIGHT * 4;

#ifdef _WIN32

TCHAR szName[] = TEXT("Local\\VideoStudioVirtualCam_Mem");
TCHAR szEventName[] = TEXT("Local\\VideoStudioVirtualCam_Event");

VirtualCameraEngine::VirtualCameraEngine()
    : m_running(false),
      m_cameraName("MyStudio Virtual Webcam"),
      m_sequence(0),
      m_hMapFile(NULL),
      m_pBuf(NULL),
      m_hEvent(NULL) {
}

VirtualCameraEngine::~VirtualCameraEngine() {
    stop();
}

void VirtualCameraEngine::setCameraName(const std::string& name) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!name.empty()) m_cameraName = name;
}

std::string VirtualCameraEngine::getCameraName() const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_cameraName;
}

bool VirtualCameraEngine::start() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_running) return true;

    m_hMapFile = CreateFileMapping(
        INVALID_HANDLE_VALUE,
        NULL,
        PAGE_READWRITE,
        0,
        static_cast<DWORD>(VCAM_MAX_PIXELS_BYTES),
        szName);

    if (m_hMapFile == NULL) {
        std::cerr << "Could not create file mapping object (" << GetLastError() << ").\n";
        return false;
    }

    m_pBuf = (unsigned char*)MapViewOfFile(
        m_hMapFile,
        FILE_MAP_ALL_ACCESS,
        0,
        0,
        VCAM_MAX_PIXELS_BYTES);

    if (m_pBuf == NULL) {
        std::cerr << "Could not map view of file (" << GetLastError() << ").\n";
        CloseHandle(m_hMapFile);
        m_hMapFile = NULL;
        return false;
    }

    m_hEvent = CreateEvent(NULL, FALSE, FALSE, szEventName);
    if (m_hEvent == NULL) {
        std::cerr << "Could not create event object (" << GetLastError() << ").\n";
        UnmapViewOfFile(m_pBuf);
        m_pBuf = NULL;
        CloseHandle(m_hMapFile);
        m_hMapFile = NULL;
        return false;
    }

    m_running = true;
    return true;
}

void VirtualCameraEngine::stop() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running) return;
    m_running = false;

    if (m_pBuf) {
        UnmapViewOfFile(m_pBuf);
        m_pBuf = NULL;
    }
    if (m_hMapFile) {
        CloseHandle(m_hMapFile);
        m_hMapFile = NULL;
    }
    if (m_hEvent) {
        CloseHandle(m_hEvent);
        m_hEvent = NULL;
    }
}

void VirtualCameraEngine::pushFrame(const unsigned char* buffer, size_t length) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running || !m_pBuf || !buffer) return;
    if (length <= VCAM_MAX_PIXELS_BYTES) {
        std::memcpy(m_pBuf, buffer, length);
        SetEvent(m_hEvent);
    }
}

void VirtualCameraEngine::pushFrameRGBA(const unsigned char* rgba, int width, int height) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running || !m_pBuf || !rgba || width <= 0 || height <= 0) return;

    std::memset(m_pBuf, 0, VCAM_MAX_PIXELS_BYTES);
    const int copyW = std::min(width, VCAM_MAX_WIDTH);
    const int copyH = std::min(height, VCAM_MAX_HEIGHT);
    const int offsetX = (VCAM_MAX_WIDTH - copyW) / 2;
    const int offsetY = (VCAM_MAX_HEIGHT - copyH) / 2;

    for (int y = 0; y < copyH; ++y) {
        const unsigned char* srcRow = rgba + static_cast<size_t>(y) * width * 4;
        unsigned char* dstRow = m_pBuf + (static_cast<size_t>(offsetY + y) * VCAM_MAX_WIDTH + offsetX) * 4;
        for (int x = 0; x < copyW; ++x) {
            const unsigned char r = srcRow[x * 4 + 0];
            const unsigned char g = srcRow[x * 4 + 1];
            const unsigned char b = srcRow[x * 4 + 2];
            const unsigned char a = srcRow[x * 4 + 3];
            dstRow[x * 4 + 0] = b;
            dstRow[x * 4 + 1] = g;
            dstRow[x * 4 + 2] = r;
            dstRow[x * 4 + 3] = a;
        }
    }
    SetEvent(m_hEvent);
}

#elif defined(__APPLE__)

static const char* MAC_VCAM_SHM_PATH = "/tmp/mystudio_vcam.shm";
static const char* MAC_VCAM_NAME_PATH = "/tmp/mystudio_vcam_name.txt";

VirtualCameraEngine::VirtualCameraEngine()
    : m_running(false),
      m_cameraName("MyStudio Virtual Webcam"),
      m_sequence(0),
      m_shmFd(-1),
      m_pShmBuf(nullptr),
      m_shmSize(sizeof(VCamShmHeader) + VCAM_MAX_PIXELS_BYTES) {
}

VirtualCameraEngine::~VirtualCameraEngine() {
    stop();
}

void VirtualCameraEngine::setCameraName(const std::string& name) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!name.empty()) {
        m_cameraName = name;
        std::ofstream out(MAC_VCAM_NAME_PATH, std::ios::trunc);
        if (out.is_open()) {
            out << m_cameraName;
        }
    }
}

std::string VirtualCameraEngine::getCameraName() const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_cameraName;
}

bool VirtualCameraEngine::start() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_running) return true;

    m_shmFd = open(MAC_VCAM_SHM_PATH, O_CREAT | O_RDWR, 0666);
    if (m_shmFd < 0) {
        std::cerr << "VirtualCameraEngine: failed to open shared memory file\n";
        return false;
    }

    if (ftruncate(m_shmFd, static_cast<off_t>(m_shmSize)) != 0) {
        std::cerr << "VirtualCameraEngine: failed to resize shared memory file\n";
        close(m_shmFd);
        m_shmFd = -1;
        return false;
    }

    void* mapped = mmap(nullptr, m_shmSize, PROT_READ | PROT_WRITE, MAP_SHARED, m_shmFd, 0);
    if (mapped == MAP_FAILED) {
        std::cerr << "VirtualCameraEngine: mmap failed\n";
        close(m_shmFd);
        m_shmFd = -1;
        return false;
    }

    m_pShmBuf = static_cast<unsigned char*>(mapped);
    auto* hdr = reinterpret_cast<VCamShmHeader*>(m_pShmBuf);
    hdr->magic = VCAM_MAGIC;
    hdr->width = 0;
    hdr->height = 0;
    hdr->sequence = 0;
    m_sequence = 0;

    std::ofstream out(MAC_VCAM_NAME_PATH, std::ios::trunc);
    if (out.is_open()) {
        out << m_cameraName;
    }

    m_running = true;
    return true;
}

void VirtualCameraEngine::stop() {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running) return;
    m_running = false;

    if (m_pShmBuf && m_pShmBuf != MAP_FAILED) {
        auto* hdr = reinterpret_cast<VCamShmHeader*>(m_pShmBuf);
        hdr->width = 0;
        hdr->height = 0;
        msync(m_pShmBuf, sizeof(VCamShmHeader), MS_ASYNC);
        munmap(m_pShmBuf, m_shmSize);
        m_pShmBuf = nullptr;
    }
    if (m_shmFd >= 0) {
        close(m_shmFd);
        m_shmFd = -1;
    }
}

void VirtualCameraEngine::pushFrame(const unsigned char* buffer, size_t length) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running || !m_pShmBuf || !buffer) return;

    const size_t copyLen = std::min(length, VCAM_MAX_PIXELS_BYTES);
    unsigned char* pixels = m_pShmBuf + sizeof(VCamShmHeader);
    std::memcpy(pixels, buffer, copyLen);

    auto* hdr = reinterpret_cast<VCamShmHeader*>(m_pShmBuf);
    hdr->magic = VCAM_MAGIC;
    hdr->width = VCAM_MAX_WIDTH;
    hdr->height = VCAM_MAX_HEIGHT;
    hdr->sequence = ++m_sequence;
}

void VirtualCameraEngine::pushFrameRGBA(const unsigned char* rgba, int width, int height) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_running || !m_pShmBuf || !rgba || width <= 0 || height <= 0) return;

    const int outW = std::min(width, VCAM_MAX_WIDTH);
    const int outH = std::min(height, VCAM_MAX_HEIGHT);
    unsigned char* pixels = m_pShmBuf + sizeof(VCamShmHeader);

    for (int y = 0; y < outH; ++y) {
        const unsigned char* srcRow = rgba + static_cast<size_t>(y) * width * 4;
        unsigned char* dstRow = pixels + static_cast<size_t>(y) * outW * 4;
        for (int x = 0; x < outW; ++x) {
            dstRow[x * 4 + 0] = srcRow[x * 4 + 2]; // B
            dstRow[x * 4 + 1] = srcRow[x * 4 + 1]; // G
            dstRow[x * 4 + 2] = srcRow[x * 4 + 0]; // R
            dstRow[x * 4 + 3] = srcRow[x * 4 + 3]; // A
        }
    }

    auto* hdr = reinterpret_cast<VCamShmHeader*>(m_pShmBuf);
    hdr->magic = VCAM_MAGIC;
    hdr->width = static_cast<uint32_t>(outW);
    hdr->height = static_cast<uint32_t>(outH);
    hdr->sequence = ++m_sequence;
}

#else

VirtualCameraEngine::VirtualCameraEngine()
    : m_running(false),
      m_cameraName("MyStudio Virtual Webcam"),
      m_sequence(0) {}

VirtualCameraEngine::~VirtualCameraEngine() {
    stop();
}

void VirtualCameraEngine::setCameraName(const std::string& name) {
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!name.empty()) m_cameraName = name;
}

std::string VirtualCameraEngine::getCameraName() const {
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_cameraName;
}

bool VirtualCameraEngine::start() {
    m_running = false;
    return false;
}

void VirtualCameraEngine::stop() {
    m_running = false;
}

void VirtualCameraEngine::pushFrame(const unsigned char*, size_t) {}
void VirtualCameraEngine::pushFrameRGBA(const unsigned char*, int, int) {}

#endif

} // namespace vs_engine
