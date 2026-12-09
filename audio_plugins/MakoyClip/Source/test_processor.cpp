#include <juce_audio_utils/juce_audio_utils.h>
#include <cmath>
#include <iostream>
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter();
int main(){
 std::unique_ptr<juce::AudioProcessor> p(createPluginFilter());
 auto check=[](bool ok){if(!ok) throw std::runtime_error("DSP regression");};
 juce::MidiBuffer midi;
 for(double sr:{44100.,48000.,96000.}){
  p->setRateAndBufferSizeDetails(sr,512); p->prepareToPlay(sr,512);
  check(p->getLatencySamples()>0);
  for(auto* param:p->getParameters()) param->setValueNotifyingHost(param->getDefaultValue());
  for(int mode=0;mode<2;++mode){
   p->getParameters()[0]->setValueNotifyingHost(static_cast<float>(mode));
   for(int size:{1,17,512,127}){
    juce::AudioBuffer<float> b(2,size);
    for(int k=0;k<100;++k){
     for(int i=0;i<size;++i){float x=2.f*std::sin(static_cast<float>((k*size+i)*0.13));b.setSample(0,i,x);b.setSample(1,i,x);}
     p->processBlock(b,midi);
     for(int i=0;i<size;++i){check(std::isfinite(b.getSample(0,i)));check(std::abs(b.getSample(0,i))<1.1f);check(std::abs(b.getSample(0,i)-b.getSample(1,i))<1e-5f);}
    }
   }
  }
  juce::MemoryBlock state; p->getStateInformation(state);check(state.getSize()>0);
  p->getParameters()[1]->setValueNotifyingHost(0.9f); p->setStateInformation(state.getData(),static_cast<int>(state.getSize()));
  check(std::abs(p->getParameters()[1]->getValue()-0.25f)<1e-5f);
  p->releaseResources();
 }
 std::cout << "OK: rates, variable blocks, modes, stereo, bounds, latency, saved state\n";
}
