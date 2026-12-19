# @getcortexlabs/mavis-compiler-frontend

The shared component pipeline for Mavis Compiler. Vue and React share the TypeScript project graph. Dart uses its own analyzer and shares component placement with both. An adapter reads source files and produces typed component declarations and a portable view tree. This package resolves the component graph, shared TypeScript models and layout, then emits the versioned IR consumed by SwiftUI and Compose.
