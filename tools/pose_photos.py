"""Every pose the camera can catch (shared/data/photos.json), from the creatures' own animations: renders each with photo_render.py and
prints it with photo_card.py to assets/scene/Images/photos: <creature>.png for the first pose, <creature>_<pose>.png for the rest, and the
same with _back, _left or _right for a photograph taken from there. Cards that exist are left alone (--all prints them again). Models and textures are only read.
  /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/pose_photos.py
"""
import glob, json, os, subprocess, sys, tempfile

BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender'
MODELS = 'assets/scene/Models/Creatures'
for creature, poses in json.load(open('shared/data/photos.json'))['poses'].items():
    name = creature.capitalize()
    glb = glob.glob(f'{MODELS}/{name}_LP*.glb')[0]
    for i, pose in enumerate(poses):
        base = creature if i == 0 else f"{creature}_{pose['id']}"  # shared/photos.ts names them the same way
        for side, angle in (('', 22), ('_back', 180), ('_left', 90), ('_right', -90)):
            card = f'{base}{side}.png'
            if os.path.exists(f'assets/scene/Images/photos/{card}') and '--all' not in sys.argv:
                continue
            shot = os.path.join(tempfile.mkdtemp(), 'shot.png')
            subprocess.run([BLENDER, '-b', '--factory-startup', '-P', 'tools/photo_render.py', '--', glb, f'{MODELS}/toon/{name}_toon.jpg', shot,
                            pose['clip'], str(pose['at']), str(angle)], check=True, stdout=subprocess.DEVNULL)
            subprocess.run([sys.executable, 'tools/photo_card.py', shot, f'assets/scene/Images/photos/{card}'], check=True)
            print(card)
