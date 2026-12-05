#import <CoreAudio/CoreAudio.h>
#import <Foundation/Foundation.h>
#include "AudioManager.h"
#include <vector>

namespace vs_engine {
namespace audio {

AudioManager::AudioManager() {}
AudioManager::~AudioManager() {}

std::vector<AudioDevice> AudioManager::getInputs() {
    return enumerateDevices(true);
}

std::vector<AudioDevice> AudioManager::getOutputs() {
    return enumerateDevices(false);
}

static std::string cfStringToStdString(CFStringRef strRef) {
    if (!strRef) return "";
    @autoreleasepool {
        NSString* nsStr = (__bridge NSString*)strRef;
        return nsStr ? std::string([nsStr UTF8String]) : "";
    }
}

static bool deviceHasChannels(AudioDeviceID deviceId, AudioObjectPropertyScope scope) {
    AudioObjectPropertyAddress addr = {
        kAudioDevicePropertyStreamConfiguration,
        scope,
        kAudioObjectPropertyElementMain
    };
    UInt32 dataSize = 0;
    if (AudioObjectGetPropertyDataSize(deviceId, &addr, 0, nullptr, &dataSize) != noErr || dataSize == 0) {
        return false;
    }
    std::vector<uint8_t> buf(dataSize);
    AudioBufferList* list = reinterpret_cast<AudioBufferList*>(buf.data());
    if (AudioObjectGetPropertyData(deviceId, &addr, 0, nullptr, &dataSize, list) != noErr) {
        return false;
    }
    UInt32 totalChannels = 0;
    for (UInt32 i = 0; i < list->mNumberBuffers; i++) {
        totalChannels += list->mBuffers[i].mNumberChannels;
    }
    return totalChannels > 0;
}

std::vector<AudioDevice> AudioManager::enumerateDevices(bool isInput) {
    std::vector<AudioDevice> devices;

    AudioObjectPropertyAddress defaultAddr = {
        isInput ? kAudioHardwarePropertyDefaultInputDevice : kAudioHardwarePropertyDefaultOutputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    AudioDeviceID defaultDeviceId = kAudioObjectUnknown;
    UInt32 defSize = sizeof(defaultDeviceId);
    AudioObjectGetPropertyData(kAudioObjectSystemObject, &defaultAddr, 0, nullptr, &defSize, &defaultDeviceId);

    AudioObjectPropertyAddress devicesAddr = {
        kAudioHardwarePropertyDevices,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    UInt32 dataSize = 0;
    if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &devicesAddr, 0, nullptr, &dataSize) != noErr || dataSize == 0) {
        return devices;
    }

    size_t count = dataSize / sizeof(AudioDeviceID);
    std::vector<AudioDeviceID> deviceIds(count);
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &devicesAddr, 0, nullptr, &dataSize, deviceIds.data()) != noErr) {
        return devices;
    }

    AudioObjectPropertyScope scope = isInput ? kAudioDevicePropertyScopeInput : kAudioDevicePropertyScopeOutput;

    for (AudioDeviceID did : deviceIds) {
        if (!deviceHasChannels(did, scope)) continue;

        CFStringRef uidRef = nullptr;
        UInt32 uidSize = sizeof(uidRef);
        AudioObjectPropertyAddress uidAddr = {
            kAudioDevicePropertyDeviceUID,
            kAudioObjectPropertyScopeGlobal,
            kAudioObjectPropertyElementMain
        };
        std::string uid;
        if (AudioObjectGetPropertyData(did, &uidAddr, 0, nullptr, &uidSize, &uidRef) == noErr && uidRef) {
            uid = cfStringToStdString(uidRef);
            CFRelease(uidRef);
        }
        if (uid.empty()) uid = std::to_string(did);

        CFStringRef nameRef = nullptr;
        UInt32 nameSize = sizeof(nameRef);
        AudioObjectPropertyAddress nameAddr = {
            kAudioDevicePropertyDeviceNameCFString,
            kAudioObjectPropertyScopeGlobal,
            kAudioObjectPropertyElementMain
        };
        std::string name = "Audio Device";
        if (AudioObjectGetPropertyData(did, &nameAddr, 0, nullptr, &nameSize, &nameRef) == noErr && nameRef) {
            name = cfStringToStdString(nameRef);
            CFRelease(nameRef);
        }

        devices.push_back({ uid, name, did == defaultDeviceId, isInput });
    }

    return devices;
}

} // namespace audio
} // namespace vs_engine
