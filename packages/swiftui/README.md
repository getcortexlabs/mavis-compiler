# @getcortexlabs/mavis-compiler-swiftui

The SwiftUI backend of [Mavis Compiler](https://mavis-compiler.getcortexlabs.com). It writes a Swift view for each component of the IR under `Views/` and a class for each shared model under `Models/`, for an iPhone and an iPad or for a Mac, and an app around them when it is asked for one.

It is a part of the compiler and is installed with it: see [`@getcortexlabs/mavis-compiler`](https://www.npmjs.com/package/@getcortexlabs/mavis-compiler).
