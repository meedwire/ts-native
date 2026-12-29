# The library of an app: what the compiler made of it (APP).
cmake_minimum_required(VERSION 3.22.1)
# C only links here: without it CMake makes a rule that does nothing.
project(app C ASM)

# With updates, the Activity loads the launcher (LAUNCHER) under this same name, and the launcher opens the app, which is another library.
if(LAUNCHER)
  add_library(app SHARED ${LAUNCHER})
  set_target_properties(app PROPERTIES LINKER_LANGUAGE C)
  target_link_libraries(app dl log m)
  set(program version)
else()
  set(program app)
endif()
add_library(${program} SHARED ${APP})
set_target_properties(${program} PROPERTIES LINKER_LANGUAGE C)
# `jnigraphics` decodes the pictures. Its functions are of API 30 and are asked for by name (quad-surface.android.ts): only a library this one
# needs is where that looks.
target_link_libraries(${program} android jnigraphics log m vulkan)
# The code that `ts-native dev` brings while the app runs is another library: this is how it finds the names of this one.
if(LIVE)
  target_link_options(app PRIVATE -Wl,-z,global)
endif()
