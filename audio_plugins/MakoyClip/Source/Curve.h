#pragma once
#include <cmath>
namespace makoy {
inline float curve(float x, float voice) {
    // Beat: unity slope and soft cubic knee; voice: rounded tanh.
    const float a = std::abs(x);
    const float beat = std::copysign(a < 1.f ? a-a*a*a/3.f : 2.f/3.f, x);
    const float vocal = std::tanh(x);
    return beat + voice * (vocal-beat);
}
}
