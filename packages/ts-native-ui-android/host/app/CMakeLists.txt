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
# What the program asks of the system with `library()` of `native:link` (the zlib of `native-kv`), as the compiler wrote it beside the program.
string(REGEX REPLACE "\\.s$" ".link.json" needs "${APP}")
if(EXISTS "${needs}")
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${needs}")
  file(READ "${needs}" asked)
  string(JSON count LENGTH "${asked}" linkRequirements)
  if(count GREATER 0)
    math(EXPR last "${count} - 1")
    foreach(index RANGE ${last})
      string(JSON flag GET "${asked}" linkRequirements ${index})
      target_link_libraries(${program} "${flag}")
    endforeach()
  endif()
endif()
# The code that `ts-native dev` brings while the app runs is another library: this is how it finds the names of this one.
if(LIVE)
  target_link_options(app PRIVATE -Wl,-z,global)
endif()
