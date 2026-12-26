import Foundation
import CoreMediaIO

let providerSource = MyStudioProviderSource(clientQueue: nil)
CMIOExtensionProvider.startService(provider: providerSource.provider)
CFRunLoopRun()
