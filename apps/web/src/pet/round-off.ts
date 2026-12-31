import { BufferAttribute, BufferGeometry, type InterleavedBufferAttribute } from 'three';

type Attribute = BufferAttribute | InterleavedBufferAttribute;
type Corners = { points: Float32Array; normals: Float32Array };

// Rounds a coarse mesh off once it has arrived, so that the outline of the cat has no corners and the file stays small.
// The idea is from beasts-by-number (MIT, github.com/czczc/beasts-by-number), whose animals get their skin in the
// browser too. Every triangle becomes four. The new corners do not lie on the old edges but on the curve that the
// normals at both ends of an edge describe. That depends on these ends alone, so two parts that touch still do.
export function roundOff(coarse: BufferGeometry) {
  const { position, normal, skinIndex, skinWeight, ...others } = coarse.attributes as Record<string, Attribute>;
  const corners = coarse.index!.array;
  const count = position!.count;
  const ends: number[] = [];
  const middles = new Map<number, number>();
  const middle = (a: number, b: number) => {
    const key = Math.min(a, b) * count + Math.max(a, b);
    let at = middles.get(key);
    if (at === undefined) {
      middles.set(key, (at = count + middles.size));
      ends.push(a, b);
    }
    return at;
  };
  const index: number[] = [];
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!];
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    index.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }

  const total = count + middles.size;
  const between = (values: Float32Array, size: number) => {
    for (let i = count; i < total; i++) {
      const [a, b] = [ends[(i - count) * 2]!, ends[(i - count) * 2 + 1]!];
      for (let k = 0; k < size; k++) values[i * size + k] = (values[a * size + k]! + values[b * size + k]!) / 2;
    }
    return values;
  };
  const read = (attribute: Attribute) => {
    const { itemSize } = attribute;
    const values = new Float32Array(total * itemSize);
    for (let i = 0; i < count; i++)
      for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = attribute.getComponent(i, k);
    return values;
  };
  const curve = ({ points, normals }: Corners) => {
    between(points, 3);
    between(normals, 3);
    for (let i = count; i < total; i++) {
      // Both from the middle of the straight edge: at a seam the same edge is there twice, and may be the other way round.
      const [a, b] = [ends[(i - count) * 2]!, ends[(i - count) * 2 + 1]!].map(end => {
        let off = 0;
        for (let k = 0; k < 3; k++) off += (points[i * 3 + k]! - points[end * 3 + k]!) * normals[end * 3 + k]!;
        // On a circle a quarter from each end is exactly right.
        return [0, 1, 2].map(k => (off / 4) * normals[end * 3 + k]!);
      });
      for (let k = 0; k < 3; k++) points[i * 3 + k]! -= a![k]! + b![k]!;
      const length = Math.hypot(normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!) || 1;
      for (let k = 0; k < 3; k++) normals[i * 3 + k]! /= length;
    }
  };

  const fine = new BufferGeometry();
  fine.setIndex(index);
  const rest = { points: read(position!), normals: read(normal!) };
  curve(rest);
  fine.setAttribute('position', new BufferAttribute(rest.points, 3));
  fine.setAttribute('normal', new BufferAttribute(rest.normals, 3));
  for (const [name, attribute] of Object.entries(others))
    fine.setAttribute(name, new BufferAttribute(between(read(attribute), attribute.itemSize), attribute.itemSize));

  // Every shape of the face is a curve of its own. The file keeps only how far it is from the resting one.
  const { position: moves, normal: turns } = coarse.morphAttributes;
  if (moves && turns) {
    fine.morphTargetsRelative = true;
    fine.morphAttributes = { position: [], normal: [] };
    moves.forEach((move, i) => {
      const shape = { points: read(move), normals: read(turns[i]!) };
      for (let k = 0; k < count * 3; k++) {
        shape.points[k]! += rest.points[k]!;
        shape.normals[k]! += rest.normals[k]!;
      }
      curve(shape);
      for (let k = 0; k < total * 3; k++) {
        shape.points[k]! -= rest.points[k]!;
        shape.normals[k]! -= rest.normals[k]!;
      }
      fine.morphAttributes.position!.push(new BufferAttribute(shape.points, 3));
      fine.morphAttributes.normal!.push(new BufferAttribute(shape.normals, 3));
    });
  }

  if (skinIndex && skinWeight) {
    const bones = new Uint16Array(total * 4);
    const weights = new Float32Array(total * 4);
    for (let i = 0; i < total; i++) {
      const pulls = new Map<number, number>();
      for (const end of i < count ? [i] : [ends[(i - count) * 2]!, ends[(i - count) * 2 + 1]!])
        for (let k = 0; k < 4; k++) {
          const bone = skinIndex.getComponent(end, k);
          pulls.set(bone, (pulls.get(bone) ?? 0) + skinWeight.getComponent(end, k));
        }
      // A corner follows four bones at most.
      const strongest = [...pulls].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = strongest.reduce((all, [, pull]) => all + pull, 0) || 1;
      strongest.forEach(([bone, pull], k) => {
        bones[i * 4 + k] = bone;
        weights[i * 4 + k] = pull / sum;
      });
    }
    fine.setAttribute('skinIndex', new BufferAttribute(bones, 4));
    fine.setAttribute('skinWeight', new BufferAttribute(weights, 4));
  }
  return fine;
}
