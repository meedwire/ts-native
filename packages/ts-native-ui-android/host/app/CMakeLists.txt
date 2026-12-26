# The library of an app: what the compiler made of it (APP) and the bitmaps of the fonts.
cmake_minimum_required(VERSION 3.22.1)
# C only links here: without it CMake makes a rule that does nothing.
project(app C ASM)

add_library(app SHARED ${APP} src/main/cpp/font_atlas_a8.S)
set_target_properties(app PROPERTIES LINKER_LANGUAGE C)
target_include_directories(app PRIVATE ${FACES})
# `.incbin` is not seen as a dependency: without this a new bitmap would keep the old one in the object.
file(GLOB BITMAPS "${FACES}/*.a8.bin")
set_source_files_properties(src/main/cpp/font_atlas_a8.S PROPERTIES OBJECT_DEPENDS "${BITMAPS}")
# `jnigraphics` decodes the pictures. Its functions are of API 30 and are asked for by name (quad-surface.android.ts): only a library this one
# needs is where that looks.
target_link_libraries(app android jnigraphics log m vulkan)
# The code that `ts-native dev` brings while the app runs is another library: this is how it finds the names of this one.
if(LIVE)
  target_link_options(app PRIVATE -Wl,-z,global)
endif()
