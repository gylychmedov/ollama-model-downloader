// Package sysinfo reports CPU, memory and disk space of the machine it runs on.
package sysinfo

import (
	"os"
	"runtime"
)

type Info struct {
	Hostname        string `json:"hostname"`
	OS              string `json:"os"`
	OSVersion       string `json:"osVersion"`
	Arch            string `json:"arch"`
	CPU             string `json:"cpu"`
	Cores           int    `json:"cores"`
	MemoryTotal     uint64 `json:"memoryTotal"`
	MemoryAvailable uint64 `json:"memoryAvailable"`
	DiskTotal       uint64 `json:"diskTotal"`
	DiskFree        uint64 `json:"diskFree"`
}

// Collect reads system information; disk space is measured for the filesystem holding dir.
func Collect(dir string) Info {
	info := Info{OS: runtime.GOOS, Arch: runtime.GOARCH, Cores: runtime.NumCPU()}
	info.Hostname, _ = os.Hostname()
	collectPlatform(&info)
	info.MemoryTotal, info.MemoryAvailable = memory()
	info.DiskTotal, info.DiskFree = diskSpace(dir)
	return info
}

// Live holds the values that change from second to second.
type Live struct {
	MemoryTotal     uint64 `json:"memoryTotal"`
	MemoryAvailable uint64 `json:"memoryAvailable"`
	DiskTotal       uint64 `json:"diskTotal"`
	DiskFree        uint64 `json:"diskFree"`
}

func CollectLive(dir string) Live {
	var l Live
	l.MemoryTotal, l.MemoryAvailable = memory()
	l.DiskTotal, l.DiskFree = diskSpace(dir)
	return l
}
