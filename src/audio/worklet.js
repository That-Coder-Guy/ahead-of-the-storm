// AudioWorklet entry point: registers the DSP kernels as 'plains-engine', 'plains-road', 'plains-wind', 'plains-rain'.
import { KERNELS, registerKernels } from './kernels.js';
registerKernels(KERNELS, AudioWorkletProcessor, registerProcessor, sampleRate);
