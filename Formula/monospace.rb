class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.9/monospace-v0.1.9-aarch64-apple-darwin.tar.gz"
      sha256 "b85b4cbe449ac7065b6294cbb035e41f6e409158dc2ffccb4f4f830b8cd89660"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.9/monospace-v0.1.9-x86_64-apple-darwin.tar.gz"
      sha256 "0af1de05b512a7296451f89bdb6e3a95e1eee603c1b097fffd6b8130fd0c172d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.9/monospace-v0.1.9-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "2a170a796a70fc49e1a4ea7a68aa9e4596fee5f5daec00639ed60e725333eb74"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.9/monospace-v0.1.9-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "cb31188391603b628fdee56c6453ce4f06c69addf306879bd8f7dad4cf76bf0c"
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
