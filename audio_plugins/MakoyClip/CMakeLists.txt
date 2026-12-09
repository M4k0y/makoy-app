cmake_minimum_required(VERSION 3.22)
project(MakoyClip VERSION 1.0.0)
set(CMAKE_OSX_ARCHITECTURES arm64)
set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0)
set(JUCE_ROOT "$ENV{HOME}/Plugins/JUCE" CACHE PATH "JUCE source")
add_subdirectory(${JUCE_ROOT} ${CMAKE_BINARY_DIR}/JUCE)
juce_add_plugin(MakoyClip COMPANY_NAME "Makoy" PLUGIN_MANUFACTURER_CODE Mkoy
 PLUGIN_CODE Mkcl FORMATS VST3 AU PRODUCT_NAME "Makoy Clip"
 IS_SYNTH FALSE NEEDS_MIDI_INPUT FALSE COPY_PLUGIN_AFTER_BUILD FALSE)
target_sources(MakoyClip PRIVATE Source/Plugin.cpp)
target_compile_features(MakoyClip PRIVATE cxx_std_17)
target_compile_definitions(MakoyClip PUBLIC JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_VST3_CAN_REPLACE_VST2=0)
target_link_libraries(MakoyClip PRIVATE juce::juce_audio_utils juce::juce_dsp
 PUBLIC juce::juce_recommended_config_flags)
juce_add_console_app(MakoyClipTest PRODUCT_NAME "MakoyClipTest")
target_sources(MakoyClipTest PRIVATE Source/test_processor.cpp)
target_compile_features(MakoyClipTest PRIVATE cxx_std_17)
target_link_libraries(MakoyClipTest PRIVATE MakoyClip juce::juce_audio_utils juce::juce_dsp)
