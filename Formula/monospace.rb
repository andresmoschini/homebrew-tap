class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  version "0.1.4"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.4/monospace-v0.1.4-aarch64-apple-darwin.tar.gz"
      sha256 "4e02e51fc28d8ef5f2e6cee361e703b957c573bdba649bddc2dd0296ee554d1c"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.4/monospace-v0.1.4-x86_64-apple-darwin.tar.gz"
      sha256 "eb39b262a9509798922eafdc02c05052f7f5ea95644492842768ad7a8edd462b"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.4/monospace-v0.1.4-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "e117ca37aabf0632cf9b792c9222a9651168b288f6b9574ec2a70dbcb5a8ccbc"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.4/monospace-v0.1.4-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "1895acc13557402f41df2f59d027c4f9913053c184e1c0a2a1c833e5e3fac45f"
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
