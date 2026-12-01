#!/usr/bin/env python3
"""Manually measured supplemental cutouts. Original RGB is never changed.

Only these measured parts are registered; dense candidate grids remain sources,
not an assertion of motion coverage. Polygons are explicit alpha selections.
"""
from collections import deque
from hashlib import sha256
import json
from pathlib import Path
from PIL import Image, ImageDraw


def extend(recipe, assets):
    sheets = {
        'supplement6': 'source/supplement/06_seat_back_and_long_seat_parts.png',
        'supplement7': 'source/supplement/07_object_and_window_assets.png',
        'supplementv2': 'source/supplement-v2/original.png',
    }
    images = {key: Image.open(assets / name).convert('RGBA') for key, name in sheets.items()}
    masks = {key: Image.new('L', image.size) for key, image in images.items()}
    for key, name in sheets.items():
        recipe['sources'] += [{'id': key, 'file': name}, {'id': key+'-mask', 'file': 'masks/'+key+'.png'}]

    def part(key, kind, sheet, box, polygon, *, direction='north', motion='idle', variant=None,
             holes=(), plane=None, scale=.45, anchor=None, offset=0, span=1, measure_panel=False):
        x,y,w,h=box
        mask=Image.new('L',(w,h)); draw=ImageDraw.Draw(mask)
        draw.polygon(polygon,fill=255)
        for hole in holes: draw.polygon(hole,fill=0)
        if kind == 'seat':
            # Each manually bounded source06 cell contains one isolated part.
            # Preserve its real bevel/outline, retaining the main connected
            # source-alpha component instead of cutting to an inner face.
            crop=images[sheet].crop((x,y,x+w,y+h)); pixels=crop.load()
            candidates=set()
            for yy in range(h):
                for xx in range(w):
                    r,g,b,a=pixels[xx,yy]
                    if a >= 45 and not (max(r,g,b)>230 and min(r,g,b)<15 and max(r,g,b)-min(r,g,b)>180) and min(r,g,b)<240:
                        candidates.add((xx,yy))
            components=[]
            while candidates:
                seed=candidates.pop(); component=[seed]; queue=deque([seed])
                while queue:
                    xx,yy=queue.popleft()
                    for point in ((xx-1,yy),(xx+1,yy),(xx,yy-1),(xx,yy+1)):
                        if point in candidates:
                            candidates.remove(point); component.append(point); queue.append(point)
                components.append(component)
            assert components, key
            mask=Image.new('L',(w,h)); out=mask.load()
            for xx,yy in max(components,key=len): out[xx,yy]=255
        # Sloped multi-width parts occupy overlapping bounding rectangles.
        # Give each an isolated local mask so neighboring parts cannot overwrite
        # or leak into each other's crop through a shared sheet mask.
        mask_id=sheet+'-mask'; mask_box=box
        if span != 1:
            mask_id=key+'-mask'; mask_box=[0,0,w,h]
            mask.save(assets/'masks'/f'{mask_id}.png')
            recipe['sources'].append({'id':mask_id,'file':f'masks/{mask_id}.png'})
        else:
            masks[sheet].paste(mask,(x,y))
        clip={'id':key,'kind':kind,'direction':direction,'motion':motion,'layer':'equipment','loop':True,
              'renderScale':scale,'subjects':0,'includesSeat':kind=='seat','includesLuggage':False,
              'frames':[{'id':key+'-0','source':sheet,'sourceRect':box,'anchor':anchor or [w//2,h],
                         'duration':160,'mask':{'source':mask_id,'sourceRect':mask_box,'channel':'luminance'}}]}
        if variant is not None: clip['variant']=variant
        if offset: clip['offsetY']=offset
        if measure_panel:
            bounds=mask.getbbox(); assert bounds, key
            # On manually isolated rectangular back panels, cross-sections
            # measure the native face slope/height while avoiding round bevels.
            left,right=bounds[0]+5,bounds[2]-6
            columns=[]
            for xx in (left,right):
                ys=[yy for yy in range(h) if mask.getpixel((xx,yy)) and images[sheet].getpixel((x+xx,y+yy))[3]>180]
                assert ys, (key,xx)
                columns.append((min(ys),max(ys)))
            if measure_panel == 'under':
                import math
                slope=(columns[1][0]-columns[0][0])/(right-left)
                relative=[yy-slope*(xx-left) for yy in range(h) for xx in range(w) if mask.getpixel((xx,yy))]
                low,high=math.floor(min(relative)),math.ceil(max(relative))
                # The lower supporting-foot envelope is the native ground line.
                # Upward vector includes the complete beam, top bevel and feet.
                plane={'origin':[left,high],'horizontal':[right-left,round(slope*(right-left))],'vertical':[0,low-high]}
            else:
                plane={'origin':[left,columns[0][0]],'horizontal':[right-left,columns[1][0]-columns[0][0]],'vertical':[0,columns[0][1]-columns[0][0]]}
        if plane: clip['wallPlane']=plane
        if span != 1: clip['seatSpan']=span
        # These real parts replace older partial shells, never duplicate selectors.
        recipe['animations'][:]=[a for a in recipe['animations'] if not (all(a.get(k)==clip.get(k) for k in ('kind','direction','motion','layer','variant')) and a.get('seatSpan',1)==span)]
        recipe['animations'].append(clip)

    part('supplement-window-frame','window-frame','supplement7',[25,972,105,113],
         [(14,5),(99,36),(99,102),(93,109),(9,78),(6,70),(6,15)],
         holes=[[(18,18),(85,44),(85,94),(18,69)]],
         plane={'origin':[18,18],'horizontal':[67,26],'vertical':[0,51]})
    part('supplement-window-glass','window-glass','supplement7',[145,991,78,83],
         [(5,5),(71,30),(71,76),(5,51)],
         plane={'origin':[5,5],'horizontal':[66,25],'vertical':[0,46]})
    # Unskewed original v2 scenery, excluding the grey gaps between panels.
    part('supplement-window-scenery','window-scenery','supplementv2',[861,250,179,51],
         [(0,0),(178,0),(178,50),(0,50)],
         plane={'origin':[0,0],'horizontal':[179,0],'vertical':[0,51]})

    # Individual raw modules share one physical hip reference. Plain rear panels
    # are distinct source drawings; the dotted front face is never used behind.
    seats={
      'standard': {'base':([27,770,61,44],[(2,18),(27,2),(58,12),(58,25),(36,40),(2,30)]),
                   'front':([29,818,53,64],[(4,4),(47,17),(48,57),(4,44)]),
                   'back':([25,883,56,65],[(5,5),(50,17),(50,59),(5,47)]),
                   'under':([25,953,58,38],[(6,7),(27,3),(53,12),(53,27),(33,32),(5,24)])},
      'priority': {'base':([755,770,66,44],[(5,18),(31,3),(62,13),(62,27),(40,40),(5,30)]),
                   'front':([754,818,55,64],[(8,4),(49,17),(49,57),(8,45)]),
                   'back':([747,883,58,65],[(6,5),(52,17),(52,59),(6,47)]),
                   'under':([747,953,58,38],[(6,7),(28,3),(53,12),(53,27),(33,32),(5,24)])}}
    for variant,parts in seats.items():
        for direction in ('north','south'):
            for motion,which in [('base','base'),('back','front' if direction=='north' else 'back'),('under','under')]:
                box,polygon=parts[which]
                part(f'seat-{variant}-{direction}-{motion}','seat','supplement6',box,polygon,
                     direction=direction,motion=motion,variant=variant,scale=.55,
                     offset=-12 if motion=='back' else (-5 if motion=='base' else 0),
                     measure_panel='under' if motion=='under' else False,
                     plane=({'origin':[polygon[0][0],polygon[0][1]], 'horizontal':[polygon[1][0]-polygon[0][0],polygon[1][1]-polygon[0][1]], 'vertical':[0,polygon[2][1]-polygon[1][1]]} if motion=='back' else
                            {'origin':[27 if variant=='standard' else 31,2 if variant=='standard' else 3], 'horizontal':[31,10], 'vertical':[-25,16]} if motion=='base' else None))
    # Native 2/5-width drawings have continuous borders. They are not enlarged
    # single chairs; each bounded part visibly contains the declared cushions.
    multi={
      ('standard',2): {'base':([105,769,92,46],{'origin':[25,3],'horizontal':[62,14],'vertical':[-22,16]}),
                       'front':([101,815,88,68],None),'back':([96,879,91,72],None),'under':([96,951,102,45],None)},
      ('standard',5): {'base':([491,765,214,61],{'origin':[33,3],'horizontal':[175,26],'vertical':[-31,14]}),
                       'front':([514,812,188,87],None),'back':([502,878,203,78],None),'under':([504,948,200,55],None)},
      ('priority',2): {'base':([831,766,94,48],{'origin':[30,3],'horizontal':[61,12],'vertical':[-26,18]}),
                       'front':([828,814,91,70],None),'back':([821,877,96,76],None),'under':([817,950,104,48],None)},
      ('priority',5): {'base':([1208,764,218,64],{'origin':[32,4],'horizontal':[180,26],'vertical':[-29,15]}),
                       'front':([1231,811,195,91],None),'back':([1205,875,225,86],None),'under':([1204,946,224,55],None)},
    }
    for (variant,span),parts in multi.items():
        for direction in ('north','south'):
            for motion,which in [('base','base'),('back','front' if direction=='north' else 'back'),('under','under')]:
                box,plane=parts[which]; w,h=box[2:]
                part(f'seat-{variant}-{direction}-{motion}-span{span}','seat','supplement6',box,
                     [(0,0),(w-1,0),(w-1,h-1),(0,h-1)],direction=direction,motion=motion,
                     variant=variant,span=span,plane=plane,measure_panel='under' if motion=='under' else motion=='back',scale=.55,
                     offset=-12 if motion=='back' else (-5 if motion=='base' else 0))

    # Actual sleeve/end fixtures, separate from cushion/back/under layers.
    for variant in ('standard','priority'):
        for side,box,polygon in [('left',[26,1000,59,86],[(7,7),(15,7),(54,42),(54,77),(46,81),(7,64)]),
                                 ('right',[97,1000,53,86],[(9,7),(16,7),(46,38),(46,77),(36,81),(7,64)])]:
            part(f'seat-{variant}-south-end-{side}','seat','supplement6',box,polygon,
                 direction='south',motion='end-'+side,variant=variant,scale=.55,
                 plane={'origin':[7,64],'horizontal':[39,17],'vertical':[0,-57]} if side=='left' else {'origin':[7,64],'horizontal':[29,17],'vertical':[2,-57]})
    # Four views of real independent luggage. No assertion that baked bags have
    # been removed from passenger art; includesLuggage still governs suppression.
    for variant,xs,y,w,h in [('backpack',[38,144,252,354],57,82,100),
                            ('briefcase',[1010,1115,1231,1326],72,77,82),
                            ('tote',[29,119,195,267],207,65,98),
                            ('suitcase',[31,116,202,282],343,65,127)]:
        for direction,x in zip(('east','west','north','south'),xs):
            # Tight alpha-aware object silhouettes are selected inside dark
            # outlines below; enclosing only the visible original component.
            box=[x,y,w,h]; crop=images['supplement7'].crop((x,y,x+w,y+h)); p=crop.load()
            mask=Image.new('L',(w,h)); out=mask.load()
            for yy in range(h):
                points=[xx for xx in range(w) if p[xx,yy][3]>100 and max(p[xx,yy][:3])<165 and max(p[xx,yy][:3])-min(p[xx,yy][:3])<90]
                if points:
                    for xx in range(min(points),max(points)+1): out[xx,yy]=255
            part(f'luggage-{variant}-{direction}','luggage','supplement7',box,[(0,0),(w-1,0),(w-1,h-1),(0,h-1)],direction=direction,variant=variant,scale=.5)
            masks['supplement7'].paste(mask,(x,y))
    for key,mask in masks.items(): mask.save(assets/'masks'/f'{key}.png')
    originals={str(p.relative_to(assets)):sha256(p.read_bytes()).hexdigest() for p in sorted((assets/'source/supplement').glob('*.png'))}
    originals['source/supplement-v2/original.png']=sha256((assets/'source/supplement-v2/original.png').read_bytes()).hexdigest()
    (assets/'supplement-source-hashes.json').write_text(json.dumps(originals,indent=2)+'\n')


def coverage(metadata):
    frames={f['id']:f for f in metadata['frames']}
    added=[a for a in metadata['animations'] if frames[a['frames'][0]]['source'].startswith('supplement')]
    return {'missing':['matching motion sets for other 19 appearances','unoccluded seated rear lower body','verified matching bagless bodies and attachment anchors'], 'supplement':{'registeredClips':len(added),'sourcesPreserved':9,
       'verifiedParts':['separate native window frame/glass','unskewed v2 scenery strip','standard/priority front and true rear modular panels, cushion and under support','separate sleeve fixtures','four luggage categories in four source views','actual 2/5-width seat components with seatSpan metadata','floor interior plane: 2316 mask pixels, no holes; original alpha preserved'],
       'unregistered':['dense transit/seated cells with ghost exposures or ambiguous motion identity','bagless v2 identities not verified against original 20','source06 3/4-width modules and source08 animation cells pending precise masks'],
       'identityPolicy':'Existing twenty IDs and their source RGB remain unchanged; no replacement with a differently dressed candidate'}}


def qa(metadata, assets, pack):
    """Replayable inspection sheet and the registered-frame provenance mapping."""
    import csv
    atlas=Image.open(pack/'atlas.png').convert('RGBA')
    frames={f['id']:f for f in metadata['frames']}
    clips=[c for c in metadata['animations'] if frames[c['frames'][0]]['source'].startswith('supplement')]
    contact=Image.new('RGB',(1000,180*((len(clips)+4)//5)),'#6e5550')
    draw=ImageDraw.Draw(contact)
    manifest=[]
    for i,c in enumerate(clips):
        f=frames[c['frames'][0]]
        sprite=atlas.crop((f['x'],f['y'],f['x']+f['width'],f['y']+f['height']))
        sprite.thumbnail((190,135))
        x=i%5*200; y=i//5*180
        draw.rectangle((x+100,y,x+199,y+139),fill='#263d46')
        contact.paste(sprite,(x+(200-sprite.width)//2,y+135-sprite.height),sprite)
        draw.text((x+3,y+145),c['id'].replace('supplement-','').replace('seat-standard-','std-').replace('seat-priority-','pri-')[:29],fill='white')
        manifest.append({'clip':c, 'frame':f, 'status':'registered-measured-cutout',
                         'attachments':'not measured; no bagless-body or luggage-state coverage claimed'})
    contact.save(assets/'supplement-contact-sheet.png')
    luggage_audit=[{'id':c['id'],'kind':c['kind'],'variant':c.get('variant'),'direction':c['direction'],'includesLuggage':c['includesLuggage'],**({'luggageMode':c['luggageMode']} if 'luggageMode' in c else {})} for c in metadata['animations'] if c['layer']=='body' and c['motion']=='idle']
    (assets/'body-luggage-audit.json').write_text(json.dumps(luggage_audit,ensure_ascii=False,indent=2)+'\n')
    (assets/'supplement-frame-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
    with (assets/'supplement-frames.csv').open('w',newline='') as handle:
        writer=csv.writer(handle)
        writer.writerow(['clip','frame','source','x','y','width','height','anchor_x','anchor_y','duration_ms','direction','motion','layer','status'])
        for row in manifest:
            c,f=row['clip'],row['frame']
            writer.writerow([c['id'],f['id'],f['source'],*f['sourceRect'],*f['sourceAnchor'],f['duration'],c['direction'],c['motion'],c['layer'],row['status']])
