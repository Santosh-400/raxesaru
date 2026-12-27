Drop a rigged zombie GLTF/GLB model here to replace the procedural fallback zombies.

Expected filename:
  zombie.glb

Recommended clip names (matched case-insensitively):
  - Walk / Run / Move   (looping locomotion)
  - Attack / Bite / Hit (played when lunging in melee range)
  - Death / Die / Fall  (played once on elimination)

Tips:
- Keep triangle count reasonable (2k-8k tris) for 60+ FPS with large waves.
- Models are cloned via SkeletonUtils.clone() so each zombie gets its own
  THREE.AnimationMixer and independent animation state.
- If zombie.glb is missing, the game automatically uses the upgraded procedural
  low-poly zombies with smooth lunge, stagger-on-hit, and collapse-on-death animations.
