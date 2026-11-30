#!/usr/bin/env python3
"""Reproducible coefficient-only update of the supplied FIX3 WASM template.

This is NOT a C++ rebuild. Each of the 60 unique FIX3 coefficients occurs once
as the four-byte immediate of f32.const (0x43), inside the code section. The
template/source hashes, locations, lengths and non-coefficient bytes are checked
before writing. If the C++ processing code changes, use build.sh with clang/lld.
Run controller float32 parity and signal regression tests after this operation.
"""
import argparse, hashlib, json, pathlib, struct
ROOT=pathlib.Path(__file__).resolve().parents[1]
TEMPLATE_HASH='6861017a997b6ec47c1911c2619823d1d100f37a4aad4f3a99531e19ef78e1fd'
SOURCE_HASH='630edbd5495e7a79dae5562a6f51782a76e81de9eb0d370b869438821476a528'
WEIGHTS_HASH='ededfd3e4deab06e45f034232c6fce93d163295ba675eed76a36de9d65d27ef4'

def leb(data,pos):
    result=shift=0
    while True:
        b=data[pos];pos+=1;result|=(b&127)<<shift
        if b<128:return result,pos
        shift+=7
        if shift>35:raise ValueError('invalid LEB128')

def flatten(w):
    assert (w['I'],w['S'],w['C'])==(9,4,2)
    return [v for row in w['WS'] for v in row]+w['BS']+[v for row in w['WC'] for v in row]+w['BC']

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--weights',type=pathlib.Path,default=ROOT/'controller-training/controller_weights.json')
    p.add_argument('--output',type=pathlib.Path,default=ROOT/'hires-hybrid-core.wasm')
    a=p.parse_args();base=ROOT/'controller-training/baseline_fix3'
    data=(base/'hires-hybrid-core.wasm').read_bytes()
    old_bytes=(base/'controller_weights.json').read_bytes()
    assert hashlib.sha256(data).hexdigest()==TEMPLATE_HASH,'unsupported WASM template'
    assert hashlib.sha256(old_bytes).hexdigest()==WEIGHTS_HASH,'unsupported original coefficients'
    assert hashlib.sha256((ROOT/'cpp-ai/hires_hybrid_core.cpp').read_bytes()).hexdigest()==SOURCE_HASH,'C++ changed; use compiler'
    assert data[:8]==b'\x00asm\x01\x00\x00\x00'
    pos=8;code_range=None
    while pos<len(data):
        section=data[pos];size,start=leb(data,pos+1);end=start+size
        if section==10:code_range=(start,end)
        pos=end
    assert pos==len(data) and code_range
    old=flatten(json.loads(old_bytes));new=flatten(json.loads(a.weights.read_text()))
    assert len(old)==len(new)==60
    patches=[];covered=set()
    for before,after in zip(old,new):
        b=struct.pack('<f',before);v=struct.pack('<f',after)
        assert data.count(b)==1,'ambiguous coefficient'
        i=data.index(b)
        assert data[i-1]==0x43 and code_range[0]<i<code_range[1]-3,'not an expected f32.const'
        assert not covered.intersection(range(i,i+4)),'overlapping coefficient'
        covered.update(range(i,i+4));patches.append((i,v))
    result=bytearray(data)
    for i,value in patches:result[i:i+4]=value
    assert len(result)==len(data)
    assert all(i in covered or a==b for i,(a,b) in enumerate(zip(data,result)))
    a.output.write_bytes(result)
    report={'method':'verified f32.const coefficient update; no C++ recompile',
            'templateSha256':TEMPLATE_HASH,'sourceSha256':SOURCE_HASH,
            'outputSha256':hashlib.sha256(result).hexdigest(),'coefficientSlots':60,
            'changedBytes':sum(a!=b for a,b in zip(data,result)),
            'outputBytes':len(result),'nonCoefficientBytesUnchanged':True}
    (ROOT/'controller-training/wasm_update_fix4.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))

if __name__=='__main__':main()
