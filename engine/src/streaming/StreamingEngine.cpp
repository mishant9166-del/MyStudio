#include "StreamingEngine.h"
#include <iostream>
#include <vector>

#ifndef _WIN32
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace vs_engine {
namespace streaming {

StreamingEngine::StreamingEngine() {}

StreamingEngine::~StreamingEngine() {
    stopStreaming();
}

#ifdef _WIN32

bool StreamingEngine::startStreaming(const std::string& ffmpegPath, const std::string& rtmpUrl, int videoBitrate, int audioBitrate, int fps) {
    if (m_isStreaming) return false;

    std::string videoPipeName = "\\\\.\\pipe\\videostudio_vid";
    std::string audioPipeName = "\\\\.\\pipe\\videostudio_aud";

    // Create video pipe
    m_hVideoPipe = CreateNamedPipeA(
        videoPipeName.c_str(),
        PIPE_ACCESS_OUTBOUND,
        PIPE_TYPE_BYTE | PIPE_WAIT,
        1,
        1920 * 1080 * 4 * 2,
        1920 * 1080 * 4 * 2,
        0,
        NULL
    );

    // Create audio pipe
    m_hAudioPipe = CreateNamedPipeA(
        audioPipeName.c_str(),
        PIPE_ACCESS_OUTBOUND,
        PIPE_TYPE_BYTE | PIPE_WAIT,
        1,
        48000 * 2 * 4 * 2,
        48000 * 2 * 4 * 2,
        0,
        NULL
    );

    if (m_hVideoPipe == INVALID_HANDLE_VALUE || m_hAudioPipe == INVALID_HANDLE_VALUE) {
        if (m_hVideoPipe != INVALID_HANDLE_VALUE) { CloseHandle(m_hVideoPipe); m_hVideoPipe = INVALID_HANDLE_VALUE; }
        if (m_hAudioPipe != INVALID_HANDLE_VALUE) { CloseHandle(m_hAudioPipe); m_hAudioPipe = INVALID_HANDLE_VALUE; }
        return false;
    }

    std::string cmd = ffmpegPath + " -y -f rawvideo -vcodec rawvideo -pix_fmt bgra -s 1920x1080 -r " + std::to_string(fps) + 
                      " -i " + videoPipeName + " -f f32le -ar 48000 -ac 2 -i " + audioPipeName + 
                      " -c:v libx264 -preset veryfast -b:v " + std::to_string(videoBitrate) + "k -maxrate " + std::to_string(videoBitrate) + "k -bufsize " + std::to_string(videoBitrate * 2) + "k" +
                      " -pix_fmt yuv420p -g " + std::to_string(fps * 2) + " -c:a aac -b:a " + std::to_string(audioBitrate) + "k -f flv \"" + rtmpUrl + "\"";

    STARTUPINFOA si;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    // Hide console window
    si.dwFlags |= STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;

    PROCESS_INFORMATION pi;
    ZeroMemory(&pi, sizeof(pi));

    std::vector<char> cmdBuf(cmd.begin(), cmd.end());
    cmdBuf.push_back('\0');

    if (!CreateProcessA(NULL, cmdBuf.data(), NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        CloseHandle(m_hVideoPipe);
        CloseHandle(m_hAudioPipe);
        m_hVideoPipe = INVALID_HANDLE_VALUE;
        m_hAudioPipe = INVALID_HANDLE_VALUE;
        return false;
    }

    m_hProcess = pi.hProcess;
    m_hThread = pi.hThread;

    m_isStreaming = true;
    m_videoConnected = false;
    m_audioConnected = false;

    m_videoThread = std::thread(&StreamingEngine::videoConnectThread, this);
    m_audioThread = std::thread(&StreamingEngine::audioConnectThread, this);

    return true;
}

void StreamingEngine::videoConnectThread() {
    if (ConnectNamedPipe(m_hVideoPipe, NULL)) {
        m_videoConnected = true;
    } else {
        if (GetLastError() == ERROR_PIPE_CONNECTED) {
            m_videoConnected = true;
        }
    }
}

void StreamingEngine::audioConnectThread() {
    if (ConnectNamedPipe(m_hAudioPipe, NULL)) {
        m_audioConnected = true;
    } else {
        if (GetLastError() == ERROR_PIPE_CONNECTED) {
            m_audioConnected = true;
        }
    }
}

void StreamingEngine::stopStreaming() {
    if (!m_isStreaming) return;
    m_isStreaming = false;

    // Disconnect and close pipes to unblock ConnectNamedPipe or WriteFile
    if (m_hVideoPipe != INVALID_HANDLE_VALUE) {
        DisconnectNamedPipe(m_hVideoPipe);
        HANDLE h = m_hVideoPipe;
        m_hVideoPipe = INVALID_HANDLE_VALUE;
        CloseHandle(h);
    }

    if (m_hAudioPipe != INVALID_HANDLE_VALUE) {
        DisconnectNamedPipe(m_hAudioPipe);
        HANDLE h = m_hAudioPipe;
        m_hAudioPipe = INVALID_HANDLE_VALUE;
        CloseHandle(h);
    }

    if (m_videoThread.joinable()) {
        m_videoThread.join();
    }
    
    if (m_audioThread.joinable()) {
        m_audioThread.join();
    }

    if (m_hProcess) {
        TerminateProcess(m_hProcess, 0);
        CloseHandle(m_hProcess);
        CloseHandle(m_hThread);
        m_hProcess = nullptr;
        m_hThread = nullptr;
    }

    m_videoConnected = false;
    m_audioConnected = false;
}

void StreamingEngine::pushVideoFrame(const uint8_t* buffer, size_t length) {
    if (!m_isStreaming || !m_videoConnected || m_hVideoPipe == INVALID_HANDLE_VALUE) return;
    std::lock_guard<std::mutex> lock(m_videoMutex);
    DWORD written = 0;
    WriteFile(m_hVideoPipe, buffer, (DWORD)length, &written, NULL);
}

void StreamingEngine::pushAudioBuffer(const uint8_t* buffer, size_t length) {
    if (!m_isStreaming || !m_audioConnected || m_hAudioPipe == INVALID_HANDLE_VALUE) return;
    std::lock_guard<std::mutex> lock(m_audioMutex);
    DWORD written = 0;
    WriteFile(m_hAudioPipe, buffer, (DWORD)length, &written, NULL);
}

#else

bool StreamingEngine::startStreaming(const std::string& ffmpegPath, const std::string& rtmpUrl, int videoBitrate, int audioBitrate, int fps) {
    if (m_isStreaming) return false;

    signal(SIGPIPE, SIG_IGN);

    pid_t selfPid = getpid();
    m_videoFifoPath = "/tmp/videostudio_vid_" + std::to_string(selfPid);
    m_audioFifoPath = "/tmp/videostudio_aud_" + std::to_string(selfPid);
    unlink(m_videoFifoPath.c_str());
    unlink(m_audioFifoPath.c_str());

    if (mkfifo(m_videoFifoPath.c_str(), 0600) != 0 || mkfifo(m_audioFifoPath.c_str(), 0600) != 0) {
        unlink(m_videoFifoPath.c_str());
        unlink(m_audioFifoPath.c_str());
        return false;
    }

    std::string fpsStr = std::to_string(fps);
    std::string vBitrateStr = std::to_string(videoBitrate) + "k";
    std::string bufSizeStr = std::to_string(videoBitrate * 2) + "k";
    std::string gopStr = std::to_string(fps * 2);
    std::string aBitrateStr = std::to_string(audioBitrate) + "k";

    pid_t pid = fork();
    if (pid < 0) {
        unlink(m_videoFifoPath.c_str());
        unlink(m_audioFifoPath.c_str());
        return false;
    }

    if (pid == 0) {
        const char* argv[] = {
            ffmpegPath.c_str(), "-y",
            "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "bgra",
            "-s", "1920x1080", "-r", fpsStr.c_str(), "-i", m_videoFifoPath.c_str(),
            "-f", "f32le", "-ar", "48000", "-ac", "2", "-i", m_audioFifoPath.c_str(),
            "-c:v", "libx264", "-preset", "veryfast",
            "-b:v", vBitrateStr.c_str(), "-maxrate", vBitrateStr.c_str(), "-bufsize", bufSizeStr.c_str(),
            "-pix_fmt", "yuv420p", "-g", gopStr.c_str(),
            "-c:a", "aac", "-b:a", aBitrateStr.c_str(),
            "-f", "flv", rtmpUrl.c_str(),
            nullptr
        };
        execvp(ffmpegPath.c_str(), const_cast<char* const*>(argv));
        _exit(127);
    }

    m_ffmpegPid = pid;
    m_isStreaming = true;
    m_videoConnected = false;
    m_audioConnected = false;

    m_videoThread = std::thread(&StreamingEngine::videoConnectThread, this);
    m_audioThread = std::thread(&StreamingEngine::audioConnectThread, this);
    return true;
}

void StreamingEngine::videoConnectThread() {
    int fd = open(m_videoFifoPath.c_str(), O_WRONLY);
    if (fd >= 0) {
        m_videoFd = fd;
        m_videoConnected = true;
    }
}

void StreamingEngine::audioConnectThread() {
    int fd = open(m_audioFifoPath.c_str(), O_WRONLY);
    if (fd >= 0) {
        m_audioFd = fd;
        m_audioConnected = true;
    }
}

void StreamingEngine::stopStreaming() {
    if (!m_isStreaming) return;
    m_isStreaming = false;

    if (m_ffmpegPid > 0) {
        kill(m_ffmpegPid, SIGTERM);
        int status = 0;
        waitpid(m_ffmpegPid, &status, 0);
        m_ffmpegPid = -1;
    }

    if (m_videoFd >= 0) {
        close(m_videoFd);
        m_videoFd = -1;
    }
    if (m_audioFd >= 0) {
        close(m_audioFd);
        m_audioFd = -1;
    }

    // Unblock connect threads if FFmpeg exited before opening the FIFOs
    if (!m_videoConnected && !m_videoFifoPath.empty()) {
        int rfd = open(m_videoFifoPath.c_str(), O_RDONLY | O_NONBLOCK);
        if (rfd >= 0) close(rfd);
    }
    if (!m_audioConnected && !m_audioFifoPath.empty()) {
        int rfd = open(m_audioFifoPath.c_str(), O_RDONLY | O_NONBLOCK);
        if (rfd >= 0) close(rfd);
    }

    if (m_videoThread.joinable()) m_videoThread.join();
    if (m_audioThread.joinable()) m_audioThread.join();

    if (!m_videoFifoPath.empty()) unlink(m_videoFifoPath.c_str());
    if (!m_audioFifoPath.empty()) unlink(m_audioFifoPath.c_str());
    m_videoFifoPath.clear();
    m_audioFifoPath.clear();

    m_videoConnected = false;
    m_audioConnected = false;
}

void StreamingEngine::pushVideoFrame(const uint8_t* buffer, size_t length) {
    if (!m_isStreaming || !m_videoConnected || m_videoFd < 0) return;
    std::lock_guard<std::mutex> lock(m_videoMutex);
    size_t total = 0;
    while (total < length) {
        ssize_t n = write(m_videoFd, buffer + total, length - total);
        if (n <= 0) break;
        total += static_cast<size_t>(n);
    }
}

void StreamingEngine::pushAudioBuffer(const uint8_t* buffer, size_t length) {
    if (!m_isStreaming || !m_audioConnected || m_audioFd < 0) return;
    std::lock_guard<std::mutex> lock(m_audioMutex);
    size_t total = 0;
    while (total < length) {
        ssize_t n = write(m_audioFd, buffer + total, length - total);
        if (n <= 0) break;
        total += static_cast<size_t>(n);
    }
}

#endif

} // namespace streaming
} // namespace vs_engine
