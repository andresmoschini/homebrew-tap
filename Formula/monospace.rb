class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.11/monospace-v0.1.11-aarch64-apple-darwin.tar.gz"
      sha256 "57db592e7a2422137cef08b32a18696e066a3789cbe50372a15ba800e7aeb6be"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.11/monospace-v0.1.11-x86_64-apple-darwin.tar.gz"
      sha256 "aaa3180fa47e4c9886e178f872227b78a41db8caeb9401cbbfac1abf2d243174"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.11/monospace-v0.1.11-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "fbeeafcf5713b41452f5cf8365cf4a1330f30be6c7b7cc902ef7bed198147131"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.11/monospace-v0.1.11-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "1f1fa4473ab93f80057c6c3e7f84fab42e0be7aa770d9d4e9bdf377f4df2d6dc"
    end
  end

  # The archive holds a single `monospace-v<version>-<target>/` directory, which Homebrew unwraps,
  # so the binary sits at the archive root by the time this runs.
  def install
    bin.install "monospace"
  end

  test do
    # The binary takes `usage: monospace [path]` and has no `--version` flag: its version is only
    # drawn in the running interface. An extra argument is rejected before the terminal is taken,
    # which makes this a non-interactive check of the argument parsing and the usage text.
    assert_match "usage: monospace [path]",
                 shell_output("#{bin}/monospace first-argument second-argument 2>&1", 1)
  end
end
