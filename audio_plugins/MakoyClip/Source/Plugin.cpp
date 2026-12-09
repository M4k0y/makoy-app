#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_dsp/juce_dsp.h>
#include "Curve.h"
class ClipEditor final : public juce::AudioProcessorEditor {
 juce::GenericAudioProcessorEditor controls;
public:
 explicit ClipEditor(juce::AudioProcessor& p):AudioProcessorEditor(p),controls(p){
  addAndMakeVisible(controls);
  controls.setColour(juce::ResizableWindow::backgroundColourId,juce::Colour(0xff17191c));
  setSize(520,360);
 }
 void paint(juce::Graphics& g) override {
  g.fillAll(juce::Colour(0xff111214));g.setColour(juce::Colours::white);
  g.setFont(28.f);g.drawText("MAKOY / CLIP",24,15,470,40,juce::Justification::centredLeft);
  g.setFont(13.f);g.setColour(juce::Colour(0xffb6bbc3));
  g.drawText("BEAT + VOZ     /     SOFT SATURATION     /     4x",24,57,470,24,juce::Justification::centredLeft);
  g.drawText("Drive compensado · Ajusta el volumen al comparar",24,getHeight()-35,470,24,juce::Justification::centredLeft);
 }
 void resized() override {controls.setBounds(16,96,getWidth()-32,getHeight()-145);}
};
class MakoyClip final : public juce::AudioProcessor {
public:
 juce::AudioProcessorValueTreeState state;
 juce::dsp::Oversampling<float> os {2, 2, juce::dsp::Oversampling<float>::filterHalfBandPolyphaseIIR, true, true};
 juce::SmoothedValue<float> drive, mix, output, mode;
 MakoyClip(): AudioProcessor(BusesProperties().withInput("Input",juce::AudioChannelSet::stereo(),true).withOutput("Output",juce::AudioChannelSet::stereo(),true)),
 state(*this,nullptr,"MakoyClip",{
 std::make_unique<juce::AudioParameterChoice>("mode","Modo",juce::StringArray{"Beat","Voz"},0),
 std::make_unique<juce::AudioParameterFloat>("drive","Drive (dB)",0.f,24.f,6.f),
 std::make_unique<juce::AudioParameterFloat>("mix","Mezcla (%)",0.f,100.f,100.f),
 std::make_unique<juce::AudioParameterFloat>("out","Salida (dB)",-24.f,0.f,-1.f)}) {}
 const juce::String getName() const override {return "Makoy Clip";}
 bool acceptsMidi() const override {return false;} bool producesMidi() const override {return false;}
 double getTailLengthSeconds() const override {return 0;}
 int getNumPrograms() override {return 1;} int getCurrentProgram() override {return 0;}
 void setCurrentProgram(int) override {} const juce::String getProgramName(int) override {return "Default";}
 void changeProgramName(int,const juce::String&) override {}
 bool isBusesLayoutSupported(const BusesLayout& l) const override {
 return l.getMainInputChannelSet()==l.getMainOutputChannelSet() && (l.getMainOutputChannelSet()==juce::AudioChannelSet::mono() || l.getMainOutputChannelSet()==juce::AudioChannelSet::stereo()); }
 void prepareToPlay(double sr,int n) override {
 os.initProcessing(static_cast<size_t>(n)); os.reset(); setLatencySamples(static_cast<int>(os.getLatencyInSamples()));
 for(auto* s:{&drive,&mix,&output,&mode}) s->reset(sr*4,0.025);
 drive.setCurrentAndTargetValue(juce::Decibels::decibelsToGain(state.getRawParameterValue("drive")->load()));
 mix.setCurrentAndTargetValue(state.getRawParameterValue("mix")->load()*0.01f);
 output.setCurrentAndTargetValue(juce::Decibels::decibelsToGain(state.getRawParameterValue("out")->load()));
 mode.setCurrentAndTargetValue(state.getRawParameterValue("mode")->load());
 }
 void releaseResources() override {os.reset();}
 void processBlock(juce::AudioBuffer<float>& b,juce::MidiBuffer&) override {
 juce::ScopedNoDenormals noDenormals;
 if(b.getNumSamples()==0) return;
 drive.setTargetValue(juce::Decibels::decibelsToGain(state.getRawParameterValue("drive")->load()));
 mix.setTargetValue(state.getRawParameterValue("mix")->load()*0.01f);
 output.setTargetValue(juce::Decibels::decibelsToGain(state.getRawParameterValue("out")->load()));
 mode.setTargetValue(state.getRawParameterValue("mode")->load());
 juce::dsp::AudioBlock<float> block(b); auto up=os.processSamplesUp(block);
 for(size_t i=0;i<up.getNumSamples();++i){
 const float d=drive.getNextValue(), m=mix.getNextValue(), o=output.getNextValue(), v=mode.getNextValue();
 for(size_t c=0;c<up.getNumChannels();++c){ auto* p=up.getChannelPointer(c); const float x=std::isfinite(p[i])?p[i]:0.f;
 // Drive is compensated to preserve small-signal gain: saturation, not a loudness button.
 const float wet=makoy::curve(x*d,v)/d;
 p[i]=(x+(wet-x)*m)*o;
 }}
 os.processSamplesDown(block);
 }
 bool hasEditor() const override {return true;}
 juce::AudioProcessorEditor* createEditor() override {return new ClipEditor(*this);}
 void getStateInformation(juce::MemoryBlock& b) override {auto xml=state.copyState().createXml(); copyXmlToBinary(*xml,b);}
 void setStateInformation(const void* d,int n) override {if(auto x=getXmlFromBinary(d,n)) if(x->hasTagName(state.state.getType())) state.replaceState(juce::ValueTree::fromXml(*x));}
};
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter(){return new MakoyClip();}
