"""Create validation-only float32 PCM with the system FluidSynth library. No audio assets are redistributed."""
import ctypes as c
import ctypes.util, sys, subprocess
from pathlib import Path
lib=c.CDLL(ctypes.util.find_library("fluidsynth"))
def fn(name,ret,*args):
    f=getattr(lib,name); f.restype=ret;f.argtypes=args;return f
ptr=c.c_void_p; integer=c.c_int; char=c.c_char_p
newset=fn('new_fluid_settings',ptr); delset=fn('delete_fluid_settings',None,ptr)
setnum=fn('fluid_settings_setnum',integer,ptr,char,c.c_double); setint=fn('fluid_settings_setint',integer,ptr,char,integer)
newsynth=fn('new_fluid_synth',ptr,ptr); delsynth=fn('delete_fluid_synth',None,ptr)
load=fn('fluid_synth_sfload',integer,ptr,char,integer)
program=fn('fluid_synth_program_select',integer,ptr,integer,integer,integer,integer)
on=fn('fluid_synth_noteon',integer,ptr,integer,integer,integer);off=fn('fluid_synth_noteoff',integer,ptr,integer,integer)
render=fn('fluid_synth_write_float',integer,ptr,integer,ptr,integer,integer,ptr,integer,integer)
def run(sf,dest,training=False):
    dest=Path(dest);dest.mkdir(exist_ok=True,parents=True)
    evaluation=[('nylon-guitar',24,0,False),('steel-guitar',25,0,False),('harp',46,0,False),
        ('picked-bass',34,0,False),('violin-held',40,0,False),('flute-held',73,0,False),('piano-chord',0,0,True),('choir-ah',52,0,False),('voice-ooh',53,0,False),('percussion',0,128,False)]
    training_patches=[('pluck-lute',24,0,False),('pluck-jazz',26,0,False),('pluck-muted',28,0,False),
        ('pluck-harp',46,0,False),('pluck-banjo',105,0,False),('pluck-koto',107,0,False),
        ('other-viola',41,0,False),('other-cello',42,0,False),('other-recorder',74,0,False),
        ('other-flute',73,0,False),('other-panflute',75,0,False),
        ('other-reed',71,0,False),('other-horn',60,0,False),('other-organ',19,0,False),
        ('other-piano',0,0,True),('other-strings-chord',48,0,True),('other-drums',0,128,False),
        ('voice-choral-ah',52,0,False),('voice-choral-oo',53,0,False)]
    for name,patch,bank,chord in (training_patches if training else evaluation):
        settings=newset();setnum(settings,b'synth.sample-rate',48000);setint(settings,b'synth.reverb.active',0);setint(settings,b'synth.chorus.active',0)
        synth=newsynth(settings);ix=load(synth,str(sf).encode(),0);assert ix>=0
        channel=9 if bank==128 else 0;assert program(synth,channel,ix,bank,patch)==0
        wave=bytearray()
        def emit(n):
            buf=(c.c_float*(2*n))();assert render(synth,n,buf,0,2,buf,1,2)==0;wave.extend(bytes(buf))
        for j,note in enumerate(([45,49,53,55,58,59,62,63,65,66,69,70,72,74,77] if training else [52,57,60,64,67,71])):
            if bank==128: note=[36,38,42,46,49,51][j%6]
            if name=='picked-bass':note-=12
            keys=[note,note+4,note+7] if chord else [note]
            for k in keys:on(synth,channel,k,82+(j%3)*8)
            emit((22400+(j%4)*3900) if training else 30000)
            for k in keys:off(synth,channel,k)
            emit(10000)
        (dest/(name+'.f32')).write_bytes(wave);delsynth(synth);delset(settings)
    if training:
        for v in ['rms','awb','kal']:
            subprocess.run(['ffmpeg','-loglevel','error','-y','-f','lavfi','-i',
                'flite=text=We are singing softly over the hill. Every vowel carries a tone. You hear the music again.:voice='+v,
                '-ar','48000','-ac','2','-f','f32le',str(dest/('voice-'+v+'.f32'))],check=True)
    else:
        subprocess.run(['ffmpeg','-loglevel','error','-y','-f','lavfi','-i',
            'flite=text=The moon is rising over a quiet river. Can you hear each voice in the music?:voice=slt',
            '-ar','48000','-ac','2','-f','f32le',str(dest/'flite-speech.f32')],check=True)
if __name__=='__main__':run(sys.argv[1],sys.argv[2],'--training' in sys.argv)
