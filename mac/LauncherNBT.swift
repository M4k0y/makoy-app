import Foundation

enum ServerListNBT {
    private static let invalid = LauncherError("No se pudo leer servers.dat. Se ha conservado la lista original.")

    private struct Reader {
        var bytes: [UInt8]
        var offset = 0

        mutating func take(_ count: Int) throws -> ArraySlice<UInt8> {
            guard count >= 0, count <= bytes.count - offset else { throw invalid }
            let start = offset
            offset += count
            return bytes[start..<offset]
        }

        mutating func number(_ width: Int) throws -> Int {
            try take(width).reduce(0) { ($0 << 8) | Int($1) }
        }

        mutating func string() throws -> String {
            let count = try number(2)
            return String(decoding: try take(count), as: UTF8.self)
        }

        mutating func skip(_ type: Int, depth: Int = 0) throws {
            guard depth < 64 else { throw invalid }
            switch type {
            case 1, 2, 3, 4, 5, 6:
                _ = try take([1, 2, 4, 8, 4, 8][type - 1])
            case 7, 11, 12:
                let count = try number(4)
                _ = try take(count * (type == 7 ? 1 : type == 11 ? 4 : 8))
            case 8: _ = try string()
            case 9:
                let element = try number(1)
                let count = try number(4)
                guard count <= bytes.count, element != 0 || count == 0 else { throw invalid }
                for _ in 0..<count { try skip(element, depth: depth + 1) }
            case 10:
                while case let child = try number(1), child != 0 {
                    _ = try string()
                    try skip(child, depth: depth + 1)
                }
            default: throw invalid
            }
        }
    }

    static func add(name: String, address: String, instance: PrismInstance) throws {
        guard Prism.java(in: instance) == nil else { throw LauncherError("Cierra Minecraft antes de añadir el servidor.") }
        let url = instance.game.appendingPathComponent("servers.dat")
        let fm = LauncherDisk.fm
        try fm.createDirectory(at: instance.game, withIntermediateDirectories: true)
        let original: Data
        if fm.fileExists(atPath: url.path) {
            guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size < 16 * 1024 * 1024 else { throw invalid }
            original = try Data(contentsOf: url)
        } else { original = Data([10, 0, 0, 0]) }
        var reader = Reader(bytes: Array(original))
        guard try reader.number(1) == 10 else { throw invalid }
        _ = try reader.string()
        var location: (Int, Int, Int)?
        while case let type = try reader.number(1), type != 0 {
            let key = try reader.string()
            if key != "servers" { try reader.skip(type); continue }
            guard type == 9, location == nil else { throw invalid }
            let element = try reader.number(1)
            let countOffset = reader.offset
            let count = try reader.number(4)
            guard count <= reader.bytes.count, element == 10 || (element == 0 && count == 0) else { throw invalid }
            for _ in 0..<count {
                while case let child = try reader.number(1), child != 0 {
                    let field = try reader.string()
                    if child == 8 && field == "ip" {
                        if try reader.string() == address { return }
                    } else { try reader.skip(child) }
                }
            }
            location = (countOffset, reader.offset, count)
        }
        guard reader.offset == reader.bytes.count else { throw invalid }
        func string(_ value: String) throws -> [UInt8] {
            var bytes: [UInt8] = []
            for unit in value.utf16 {
                switch unit {
                case 1...127: bytes.append(UInt8(unit))
                case 0...2047: bytes += [UInt8(192 | unit >> 6), UInt8(128 | unit & 63)]
                default: bytes += [UInt8(224 | unit >> 12), UInt8(128 | (unit >> 6) & 63), UInt8(128 | unit & 63)]
                }
            }
            guard bytes.count <= 65535 else { throw invalid }
            return [UInt8(bytes.count >> 8), UInt8(bytes.count & 255)] + bytes
        }
        let entry = try [UInt8(8)] + string("name") + string(name) + [8] + string("ip") + string(address) + [0]
        if let (countOffset, insertion, count) = location {
            reader.bytes.insert(contentsOf: entry, at: insertion)
            reader.bytes[countOffset - 1] = 10
            for index in 0..<4 { reader.bytes[countOffset + index] = UInt8(((count + 1) >> ((3 - index) * 8)) & 255) }
        } else {
            reader.bytes.insert(contentsOf: try [UInt8(9)] + string("servers") + [10, 0, 0, 0, 1] + entry,
                                at: reader.bytes.count - 1)
        }
        if fm.fileExists(atPath: url.path), try Data(contentsOf: url) != original { throw invalid }
        try Data(reader.bytes).write(to: url, options: .atomic)
    }
}
