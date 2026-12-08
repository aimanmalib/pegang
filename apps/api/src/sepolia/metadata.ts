// ERC-721 metadata of the Base Sepolia (testnet) Holder Pass (SP5): the mirror contract's baseURI is
// <site>/api/pass/sepolia/, so tokenURI(id) = /api/pass/sepolia/<id> (served with or without ".json") and
// contractURI = /api/pass/sepolia/contract.json. Read from the mirror contract only; every name carries the testnet label.
import type { FastifyInstance } from "fastify";
import { parseAbi, type PublicClient } from "viem";
import { loadMessages } from "../config.js";
import type { Hex } from "../engine/types.js";
import { memo } from "../pass/chain.js";

const ABI = parseAbi(["function ownerOf(uint256) view returns (address)", "function clubsOf(address) view returns (address[])"]);

export interface PassMetaText {
  name: string;
  description: string;
  network: string;
  networkValue: string;
  clubs: string;
  contractName: string;
  contractDescription: string;
}

export interface SepoliaMetaDeps {
  client: PublicClient;
  pass: Hex;
  explorer: string;
  publicUrl: string;
  /** Site link preview image path (limits.json web.og.image_path). */
  imagePath: string;
  cacheS: number;
  text?: PassMetaText;
}

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ""));

export function registerSepoliaMetadata(app: FastifyInstance, d: SepoliaMetaDeps): void {
  const text = d.text ?? (loadMessages("en") as { passMeta: PassMetaText }).passMeta;
  const image = `${d.publicUrl}${d.imagePath}`;
  const owners = memo<{ owner: Hex; clubs: number } | null>(d.cacheS, 500, Date.now, (v) => v !== null);
  const read = (id: bigint) =>
    owners(id.toString(), async () => {
      try {
        const owner = (await d.client.readContract({ address: d.pass, abi: ABI, functionName: "ownerOf", args: [id] })) as Hex;
        const clubs = (await d.client.readContract({ address: d.pass, abi: ABI, functionName: "clubsOf", args: [owner] })) as Hex[];
        return { owner, clubs: clubs.length };
      } catch {
        return null; // ownerOf reverts for an id never issued (or burned)
      }
    });

  app.get<{ Params: { file: string } }>("/api/pass/sepolia/:file", async (req, reply) => {
    const file = req.params.file;
    reply.header("cache-control", `public, max-age=${d.cacheS}`);
    if (file === "contract.json") {
      return { name: text.contractName, description: text.contractDescription, image, external_link: d.publicUrl };
    }
    const m = /^(\d{1,12})(\.json)?$/.exec(file);
    if (!m) return reply.code(404).send({ error: "not_found" });
    const id = BigInt(m[1] as string);
    const v = await read(id);
    if (!v) return reply.code(404).send({ error: "no_pass" });
    return {
      name: fill(text.name, { n: id.toString() }),
      description: text.description,
      image,
      external_url: `${d.explorer.replace(/\/$/, "")}/token/${d.pass}/instance/${id}`,
      attributes: [
        { trait_type: text.network, value: text.networkValue },
        { trait_type: text.clubs, value: v.clubs },
      ],
    };
  });
}
