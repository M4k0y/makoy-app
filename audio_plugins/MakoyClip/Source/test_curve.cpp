#include "Curve.h"
#include <cassert>
#include <initializer_list>
int main() {
 for(float mode : {0.f, 1.f}) {
  float prev=-1.f;
  for(int i=-100000;i<=100000;++i){
   float x=i/1000.f, y=makoy::curve(x,mode);
   assert(std::isfinite(y)); assert(std::abs(y)<=1.f);
   assert(y>=prev-1e-6f); prev=y;
   assert(std::abs(y+makoy::curve(-x,mode))<1e-6f);
  }
  assert(std::abs(makoy::curve(0.0001f,mode)-0.0001f)<1e-7f);
 }
 assert(std::abs(makoy::curve(1.f-1e-5f,0)-makoy::curve(1.f+1e-5f,0))<1e-5f);
 assert(std::abs(makoy::curve(2.f,0)-makoy::curve(2.f,1))>0.1f);
}
